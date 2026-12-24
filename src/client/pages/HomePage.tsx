import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import type { Activity } from '../../shared/domain.ts';
import {
  RuleError,
  formatClock,
  formatDuration,
  validateHuntDuration,
} from '../../shared/domain.ts';
import type {
  CatalogResponse,
  CreateSessionInput,
  LoadoutView,
  SessionListResponse,
  SessionView,
} from '../../shared/types.ts';
import { api, errorMessage } from '../api.ts';
import { GoalOverview } from '../components/GoalOverview.tsx';
import { Icon } from '../icons.tsx';
import { readLastSceneId, rememberSceneId } from '../mapMemory.ts';
import {
  ActivityMark,
  ErrorBlock,
  Modal,
  StatusBadge,
  useToast,
} from '../ui.tsx';
import {
  bpToInput,
  formatDropRate,
  formatPanelValue,
  formatShortDateTime,
  parseCountInput,
  parsePanelValueInput,
  parsePercentToBp,
  sessionTitle,
} from '../utils.ts';
import { navigate } from '../App.tsx';

const STEP_PRESETS = [1, 10, 30, 60];

export function HomePage({
  catalog,
  refreshCatalog,
}: {
  catalog: CatalogResponse;
  refreshCatalog: () => Promise<CatalogResponse>;
}) {
  const toast = useToast();
  const activeScenes = catalog.scenes.filter((scene) => scene.active);
  const activeModes = catalog.modes.filter((mode) => mode.active);
  const [sessions, setSessions] = useState<SessionView[]>([]);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [activity, setActivity] = useState<Activity>('hunt');
  const [sceneId, setSceneId] = useState(() => readLastSceneId(activeScenes));
  const [modeId, setModeId] = useState(activeModes[0]?.id ?? '');
  const [durationMinutes, setDurationMinutes] = useState('');
  const [durationExtraSeconds, setDurationExtraSeconds] = useState('0');
  const [kills, setKills] = useState('');
  const [step, setStep] = useState(String(catalog.settings.defaultRoundingStepSeconds));
  const [decimals, setDecimals] = useState(String(catalog.settings.defaultRateDecimals));
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [loadoutEditing, setLoadoutEditing] = useState<LoadoutView | null>(null);
  const [activatingSlot, setActivatingSlot] = useState<number | null>(null);

  const loadSessions = useCallback(async () => {
    try {
      const data = await api<SessionListResponse>('/api/sessions');
      setSessions(data.sessions);
      setSessionsError(null);
    } catch (error) {
      setSessionsError(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const hasRunning = sessions.some((session) => session.status === 'running');
  useEffect(() => {
    if (!hasRunning) return;
    const timer = window.setInterval(() => void loadSessions(), 1000);
    return () => window.clearInterval(timer);
  }, [hasRunning, loadSessions]);

  const running = sessions.find((session) => session.status === 'running');
  const pending = sessions.filter((session) => session.status === 'pending');
  const recent = sessions
    .filter((session) => session.status !== 'running' && session.status !== 'void')
    .slice(0, 3);
  const activeLoadout = catalog.loadouts.find(
    (loadout) => loadout.slot === catalog.settings.activeLoadoutSlot,
  );
  const huntDuration = useMemo(() => {
    const minutes = Number(durationMinutes);
    const seconds = Number(durationExtraSeconds);
    if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) return 0;
    return minutes * 60 + seconds;
  }, [durationMinutes, durationExtraSeconds]);

  useEffect(() => {
    if (activeScenes.length > 0 && !activeScenes.some((scene) => scene.id === sceneId)) {
      setSceneId(activeScenes[0]!.id);
    }
  }, [activeScenes, sceneId]);
  useEffect(() => {
    if (activeModes.length > 0 && !activeModes.some((mode) => mode.id === modeId)) {
      setModeId(activeModes[0]!.id);
    }
  }, [activeModes, modeId]);

  function chooseActivity(next: Activity) {
    setActivity(next);
    if (next === 'hunt') setSceneId(readLastSceneId(activeScenes));
    setFormError(null);
  }

  function chooseScene(nextSceneId: string) {
    setSceneId(nextSceneId);
    rememberSceneId(nextSceneId);
  }

  async function activateLoadout(slot: number) {
    if (slot === catalog.settings.activeLoadoutSlot || activatingSlot !== null) return;
    setActivatingSlot(slot);
    try {
      await api(`/api/loadouts/${slot}/activate`, { method: 'POST' });
      await refreshCatalog();
      toast('出战装备已切换。下一局会按这套配置记录。');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setActivatingSlot(null);
    }
  }

  async function submitSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const stepSeconds = Number(step);
    const rateDecimals = Number(decimals);
    if (
      !Number.isInteger(stepSeconds) ||
      stepSeconds < 1 ||
      stepSeconds > 86400
    ) {
      setFormError('用时取整单位必须是正整数秒。');
      return;
    }
    if (!Number.isInteger(rateDecimals) || rateDecimals < 0 || rateDecimals > 6) {
      setFormError('均产小数位必须是 0–6。');
      return;
    }

    const payload: CreateSessionInput = {
      activity,
      roundingStepSeconds: stepSeconds,
      rateDecimals,
      note,
      loadoutSlot: catalog.settings.activeLoadoutSlot,
    };

    if (activity === 'hunt') {
      const minutes = Number(durationMinutes);
      const seconds = Number(durationExtraSeconds);
      if (
        !Number.isInteger(minutes) ||
        minutes < 0 ||
        !Number.isInteger(seconds) ||
        seconds < 0 ||
        seconds > 59
      ) {
        setFormError('实际用时请填写非负整数分钟和 0–59 秒。');
        return;
      }
      const durationSeconds = minutes * 60 + seconds;
      try {
        validateHuntDuration(durationSeconds);
      } catch (error) {
        setFormError(error instanceof RuleError ? error.message : errorMessage(error));
        return;
      }
      if (stepSeconds > durationSeconds) {
        setFormError('用时取整单位不能大于本局实际用时。');
        return;
      }
      if (!sceneId || !modeId) {
        setFormError('请选择场景和模式。');
        return;
      }
      let killsValue: number | null = null;
      if (kills.trim() !== '') {
        killsValue = parseCountInput(kills);
        if (killsValue === null) {
          setFormError('击杀数量必须是非负整数，不填表示未记录。');
          return;
        }
      }
      payload.sceneId = sceneId;
      payload.modeId = modeId;
      payload.durationSeconds = durationSeconds;
      payload.monsterKills = killsValue;
    } else {
      payload.monsterKills = null;
    }

    setSubmitting(true);
    try {
      const created = await api<SessionView>('/api/sessions', {
        method: 'POST',
        body: payload,
      });
      toast(
        activity === 'hunt'
          ? '本局用时已记下，请继续补充掉落并确认。'
          : '爬塔计时已开始，结束时再填写楼层和掉落。',
      );
      navigate(`/session/${created.id}`);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page home-page">
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">LOCAL RUN LEDGER · Q区记录台</div>
          <h1>把每一局，算清楚。</h1>
          <p>
            刷怪结束后补录用时、击杀和掉落；爬塔开始时计时，结束时再补层数。每一局最终都回到可比较的均产。
          </p>
        </div>
        <div className="hero-seal" aria-hidden="true">
          <div className="seal-ring">
            <svg className="seal-ornament" viewBox="0 0 160 160" aria-hidden="true">
              <circle className="seal-ticks" cx="80" cy="80" r="67" />
              <path
                className="seal-cardinals"
                d="M80 4 85 10 80 16 75 10ZM80 144 85 150 80 156 75 150ZM4 80 10 75 16 80 10 85ZM144 80 150 75 156 80 150 85Z"
              />
              <path
                className="seal-needle"
                d="M80 21 86 35 80 32 74 35ZM80 139 86 125 80 128 74 125Z"
              />
              <path
                className="seal-leaf"
                transform="translate(72 18) scale(0.5)"
                d="M16 2 18.4 7l3-1.3-.5 4 4.6-1.5-1.8 4.2 4.1 1.3-3.2 3.2 3.6 2.1-4.2 2 .8 3-4.6-.8-1.3 4.7-1.2-4.7-4.6.8.8-3-4.2-2 3.6-2.1-3.2-3.2 4.1-1.3-1.8-4.2 4.6 1.5-.5-4 3 1.3L16 2Z"
              />
            </svg>
            <div className="seal-core">
              <span>QUANAH</span>
              <strong>TRACKER</strong>
              <em>GMS Quanah World</em>
            </div>
          </div>
          <span className="seal-caption">RECORD · REVIEW · REPEAT</span>
        </div>
      </section>

      <GoalOverview catalog={catalog} />

      {sessionsError && !hasRunning && (
        <ErrorBlock message={sessionsError} onRetry={() => void loadSessions()} />
      )}

      {running && <LiveRunCard session={running} />}

      {pending.length > 0 && (
        <div className="pending-strip">
          <div className="pending-strip-head">
            <Icon name="info" size={18} />
            <strong>
              当前有 1 局等待补充并确认，确认前不会进入统计，也不会自动加入现有资源。
            </strong>
          </div>
          <div className="pending-links">
            {pending.slice(0, 1).map((session) => (
              <a className="pending-link" href={`#/session/${session.id}`} key={session.id}>
                <span>{sessionTitle(session)}</span>
                <small>{formatShortDateTime(session.startedAt)}</small>
                <Icon name="chevronRight" size={15} />
              </a>
            ))}
          </div>
        </div>
      )}

      {running ? (
        <section className="card locked-start">
          <div className="locked-icon">
            <Icon name="tower" size={26} />
          </div>
          <div>
            <h2>当前有一次爬塔正在计时</h2>
            <p>计时不设上限，需要你手动结束。结束之后再填写本次楼层、掉落和击杀。</p>
          </div>
          <a className="button button-primary" href={`#/session/${running.id}`}>
            打开当前记录
            <Icon name="chevronRight" size={17} />
          </a>
        </section>
      ) : pending.length > 0 ? (
        <section className="card locked-start">
          <div className="locked-icon">
            <Icon name="history" size={26} />
          </div>
          <div>
            <h2>请先确认上一局记录</h2>
            <p>同一时间只允许一项活动。确认当前这一局后，才能开始新的刷怪或爬塔。</p>
          </div>
          <a className="button button-primary" href={`#/session/${pending[0]!.id}`}>
            打开待确认记录
            <Icon name="chevronRight" size={17} />
          </a>
        </section>
      ) : (
        <>
          <LoadoutSection
            catalog={catalog}
            activatingSlot={activatingSlot}
            onActivate={(slot) => void activateLoadout(slot)}
            onEdit={setLoadoutEditing}
          />

          <form className="card start-card" onSubmit={submitSession}>
            <div className="card-heading">
              <div>
                <div className="eyebrow">
                  {activity === 'hunt' ? 'RECORD A HUNT' : 'START A CLIMB'}
                </div>
                <h2>
                  {activity === 'hunt' ? '记录一局刷怪' : '开始一次爬塔计时'}
                </h2>
              </div>
              <div className="start-summary">
                <span>{activity === 'hunt' ? '刷怪 · 结束后补录' : '爬塔 · 手动计时'}</span>
              </div>
            </div>

            <div className="form-grid">
              <section className="form-section">
                <div className="section-number">01</div>
                <div className="section-title">
                  <h3>选择这一局</h3>
                  <p>
                    {activity === 'hunt'
                      ? '结束后再记录；先选择地图与队伍的作战方式。'
                      : '先开始计时。层数不预填，等本次结束后再补。'}
                  </p>
                </div>
                <div className="activity-picker" role="group" aria-label="活动类型">
                  <button
                    type="button"
                    className={`activity-option${activity === 'hunt' ? ' active' : ''}`}
                    aria-pressed={activity === 'hunt'}
                    onClick={() => chooseActivity('hunt')}
                  >
                    <span className="activity-option-icon">
                      <Icon name="sword" />
                    </span>
                    <span className="activity-option-copy">
                      <strong>刷怪</strong>
                      <small>结束后填实际用时 · 击杀与掉落</small>
                    </span>
                    <span className="radio-mark" />
                  </button>
                  <button
                    type="button"
                    className={`activity-option${activity === 'tower' ? ' active' : ''}`}
                    aria-pressed={activity === 'tower'}
                    onClick={() => chooseActivity('tower')}
                  >
                    <span className="activity-option-icon">
                      <Icon name="tower" />
                    </span>
                    <span className="activity-option-copy">
                      <strong>爬塔</strong>
                      <small>立即计时 · 结束后填层数 · 不设时长上限</small>
                    </span>
                    <span className="radio-mark" />
                  </button>
                </div>

                {activity === 'hunt' ? (
                  <>
                    <div className="field-group">
                      <div className="field-label-line">
                        <span className="field-label">场景</span>
                        <small>1-1 至 3-3</small>
                      </div>
                      <div className="stage-grid" role="group" aria-label="刷怪场景">
                        {activeScenes.map((scene) => (
                          <button
                            type="button"
                            key={scene.id}
                            className={`stage-button${sceneId === scene.id ? ' active' : ''}`}
                            aria-pressed={sceneId === scene.id}
                            onClick={() => chooseScene(scene.id)}
                          >
                            {scene.name}
                          </button>
                        ))}
                      </div>
                      {activeScenes.length === 0 && (
                        <p className="inline-warning">没有启用中的场景，请先到“物品与目录”添加或启用。</p>
                      )}
                    </div>
                    <div className="field-group">
                      <div className="field-label-line">
                        <span className="field-label">模式</span>
                      </div>
                      <div className="mode-chips" role="group" aria-label="刷怪模式">
                        {activeModes.map((mode) => (
                          <button
                            type="button"
                            key={mode.id}
                            className={`mode-chip${modeId === mode.id ? ' active' : ''}`}
                            aria-pressed={modeId === mode.id}
                            onClick={() => setModeId(mode.id)}
                          >
                            {mode.name}
                          </button>
                        ))}
                      </div>
                      {activeModes.length === 0 && (
                        <p className="inline-warning">没有启用中的模式，请先到“物品与目录”添加或启用。</p>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="tower-prep-note">
                    <div className="tower-prep-icon">
                      <Icon name="clock" size={23} />
                    </div>
                    <div>
                      <strong>先计时，后补层数</strong>
                      <p>
                        点下“开始计时”后计时一直走，没有计划时长，也不设时长上限。
                        手动结束后，再补本次的结束层和整局总掉落；楼层范围统一为 1–结束层。
                      </p>
                    </div>
                  </div>
                )}
              </section>

              <section className="form-section">
                <div className="section-number">02</div>
                <div className="section-title">
                  <h3>{activity === 'hunt' ? '用时、击杀与口径' : '计时与口径'}</h3>
                  <p>
                    {activity === 'hunt'
                      ? '填这次刷怪真正的用时和战斗统计，不是进图前的计划。'
                      : '关闭页面计时也会继续，结束后再回到记录页。'}
                  </p>
                </div>

                {activity === 'hunt' && (
                  <>
                    <div className="field-group">
                      <div className="field-label-line">
                        <span className="field-label">实际用时</span>
                      </div>
                      <div className="time-inputs">
                        <label className="input-with-suffix">
                          <input
                            aria-label="实际用时分钟数"
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={2}
                            placeholder="0"
                            value={durationMinutes}
                            onChange={(event) =>
                              setDurationMinutes(
                                event.target.value.replace(/\D/g, '').slice(0, 2),
                              )
                            }
                          />
                          <span>分钟</span>
                        </label>
                        <label className="input-with-suffix">
                          <input
                            aria-label="实际用时额外秒数"
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={2}
                            placeholder="00"
                            value={durationExtraSeconds}
                            onChange={(event) =>
                              setDurationExtraSeconds(
                                event.target.value.replace(/\D/g, '').slice(0, 2),
                              )
                            }
                          />
                          <span>秒</span>
                        </label>
                      </div>
                      <p className="helper-text">
                        结束时填入即可。这样清包、临时离开等不计入刷怪用时的部分不用被计时器绑住。
                      </p>
                    </div>
                    <label className="field-block field-kills">
                      <span className="field-label">
                        击杀数量 <small>可选，照游戏内战斗统计填写</small>
                      </span>
                      <input
                        aria-label="击杀数量"
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="未记录"
                        value={kills}
                        onChange={(event) => setKills(event.target.value)}
                      />
                    </label>
                  </>
                )}

                <div className="field-group two-column-fields">
                  <label className="field-block">
                    <span className="field-label">用时向下取整</span>
                    <div className="input-with-suffix">
                      <input
                        aria-label="用时取整单位（秒）"
                        type="number"
                        min={1}
                        max={86400}
                        value={step}
                        onChange={(event) => setStep(event.target.value)}
                      />
                      <span>秒</span>
                    </div>
                  </label>
                  <label className="field-block">
                    <span className="field-label">均产小数位</span>
                    <select
                      aria-label="均产小数位"
                      value={decimals}
                      onChange={(event) => setDecimals(event.target.value)}
                    >
                      {[0, 1, 2, 3, 4, 5, 6].map((value) => (
                        <option key={value} value={value}>
                          {value} 位小数
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="quick-chips">
                  {STEP_PRESETS.map((seconds) => (
                    <button
                      type="button"
                      className={`quick-chip${Number(step) === seconds ? ' active' : ''}`}
                      key={seconds}
                      onClick={() => setStep(String(seconds))}
                    >
                      {seconds === 60 ? '1 分钟' : `${seconds} 秒`}
                    </button>
                  ))}
                </div>
                <div className="formula-note">
                  <Icon name="info" size={16} />
                  <span>
                    计时取整示例：13 分 40 秒按 60 秒向下取整，按 13 分钟算均产；均产也向下截断。
                  </span>
                </div>

                <label className="field-block field-note">
                  <span className="field-label">备注 <small>可选</small></span>
                  <input
                    type="text"
                    maxLength={500}
                    placeholder="例如：活动加成、临时队伍说明…"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                  />
                </label>
              </section>
            </div>

            {formError && <div className="inline-error" role="alert">{formError}</div>}
            <div className="start-foot">
              <div className="start-foot-copy">
                <span className="start-foot-label">
                  {activity === 'hunt' ? '本局将记录' : '计时开始后'}
                </span>
                <span>
                  {activity === 'hunt'
                    ? `${activeScenes.find((scene) => scene.id === sceneId)?.name ?? '—'} · ${
                        activeModes.find((mode) => mode.id === modeId)?.name ?? '—'
                      }`
                    : '结束后再填写本次楼层与掉落'}
                  <i />
                  {activity === 'hunt' ? formatClock(huntDuration) : '手动结束'}
                  <i />
                  {activeLoadout?.name ?? '未选择装备方案'}
                </span>
              </div>
              <button
                className="button button-primary button-large"
                type="submit"
                disabled={
                  submitting ||
                  (activity === 'hunt' &&
                    (activeScenes.length === 0 || activeModes.length === 0))
                }
              >
                <Icon name={activity === 'hunt' ? 'save' : 'play'} size={18} />
                {submitting
                  ? '正在保存…'
                  : activity === 'hunt'
                    ? '记下用时，继续补录'
                    : '开始计时'}
              </button>
            </div>
          </form>
        </>
      )}

      {recent.length > 0 && (
        <section className="recent-section">
          <div className="section-heading-row">
            <div>
              <div className="eyebrow">RECENT</div>
              <h2>最近记录</h2>
            </div>
            <a className="text-link" href="#/history">
              查看全部 <Icon name="chevronRight" size={15} />
            </a>
          </div>
          <div className="recent-grid">
            {recent.map((session) => (
              <a className="recent-card" href={`#/session/${session.id}`} key={session.id}>
                <div className="recent-top">
                  <ActivityMark activity={session.activity} compact />
                  <StatusBadge status={session.status} />
                </div>
                <strong>{sessionTitle(session)}</strong>
                <div className="recent-meta">
                  <span>{formatShortDateTime(session.startedAt)}</span>
                  <span>{formatDuration(session.effectiveSeconds ?? 0)} 有效</span>
                  {session.monsterKills !== null && (
                    <span>击杀 {session.monsterKills.toLocaleString('zh-CN')}</span>
                  )}
                </div>
                <Icon name="chevronRight" size={17} />
              </a>
            ))}
          </div>
        </section>
      )}

      {loadoutEditing && (
        <LoadoutDialog
          loadout={loadoutEditing}
          onClose={() => setLoadoutEditing(null)}
          onSaved={async () => {
            await refreshCatalog();
            setLoadoutEditing(null);
          }}
        />
      )}
    </div>
  );
}

function LoadoutSection({
  catalog,
  activatingSlot,
  onActivate,
  onEdit,
}: {
  catalog: CatalogResponse;
  activatingSlot: number | null;
  onActivate: (slot: number) => void;
  onEdit: (loadout: LoadoutView) => void;
}) {
  return (
    <section className="loadout-section">
      <div className="section-heading-row loadout-heading">
        <div>
          <div className="eyebrow">BATTLE LOADOUT</div>
          <h2>出战装备</h2>
          <p>
            进图前选一套。面板数值以 M（百万）为单位。本局会保存当时的名称、面板、掉率和备注；之后改方案不会改写旧局。
          </p>
        </div>
      </div>
      <div className="loadout-grid">
        {catalog.loadouts.map((loadout) => {
          const active = loadout.slot === catalog.settings.activeLoadoutSlot;
          return (
            <div className={`loadout-card${active ? ' active' : ''}`} key={loadout.slot}>
              <button
                type="button"
                className="loadout-select"
                aria-pressed={active}
                disabled={activatingSlot !== null}
                onClick={() => onActivate(loadout.slot)}
              >
                <span className="loadout-card-top">
                  <span className="loadout-radio">
                    {active && <Icon name="check" size={13} />}
                  </span>
                  <strong>{loadout.name}</strong>
                  {active && <span className="loadout-active-label">本次使用</span>}
                </span>
                <span className="loadout-stats">
                  <span>面板 <b>{formatPanelValue(loadout.panelValue)}</b></span>
                  <span>掉率 <b>{formatDropRate(loadout.dropRateBp)}</b></span>
                </span>
                <span className="loadout-note">
                  {loadout.note || '还没有备注，可点右侧编辑补充。'}
                </span>
              </button>
              <button
                type="button"
                className="icon-button loadout-edit"
                aria-label={`编辑 ${loadout.name}`}
                title="编辑方案名称、面板、掉率和备注"
                onClick={() => onEdit(loadout)}
              >
                <Icon name="edit" size={17} />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function LoadoutDialog({
  loadout,
  onClose,
  onSaved,
}: {
  loadout: LoadoutView;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [name, setName] = useState(loadout.name);
  const [panelInput, setPanelInput] = useState(
    loadout.panelValue === null ? '' : String(loadout.panelValue),
  );
  const [dropInput, setDropInput] = useState(bpToInput(loadout.dropRateBp));
  const [note, setNote] = useState(loadout.note);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('请填写方案名称。');
      return;
    }
    const panelValue =
      panelInput.trim() === '' ? null : parsePanelValueInput(panelInput);
    if (panelValue !== null && Number.isNaN(panelValue)) {
      setError('面板数值必须是非负数，单位为 M（百万）；不填表示未记录。');
      return;
    }
    const dropRateBp = parsePercentToBp(dropInput);
    if (dropRateBp !== null && Number.isNaN(dropRateBp)) {
      setError('掉率数值请填写 0%–500% 的百分比，最多两位小数，如 180 或 180.5；不填表示未记录。');
      return;
    }
    if (dropRateBp !== null && dropRateBp > 50_000) {
      setError('掉率加成范围是 0%–500%，最多两位小数；不填表示未记录。');
      return;
    }
    setBusy(true);
    try {
      await api(`/api/loadouts/${loadout.slot}`, {
        method: 'PATCH',
        body: { name, note, panelValue, dropRateBp },
      });
      toast('装备方案默认值已保存。');
      await onSaved();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      wide
      title={`编辑 ${loadout.name}`}
      eyebrow={`LOADOUT ${loadout.slot}`}
      onClose={onClose}
      footer={
        <>
          <button className="button button-quiet" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            className="button button-primary"
            type="submit"
            form="loadout-form"
            disabled={busy}
          >
            <Icon name="save" size={17} /> {busy ? '正在保存…' : '保存方案默认值'}
          </button>
        </>
      }
    >
      <form id="loadout-form" className="dialog-form" onSubmit={save}>
        <label className="field-block">
          <span className="field-label">方案名称 <em>必填</em></span>
          <input
            aria-label="装备方案名称"
            type="text"
            maxLength={60}
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className="dialog-grid">
          <label className="field-block">
            <span className="field-label">面板数值 <small>可选，最多两位小数</small></span>
            <div className="input-with-suffix">
              <input
                aria-label="装备方案面板数值"
                inputMode="decimal"
                placeholder="不填表示未记录"
                value={panelInput}
                onChange={(event) => setPanelInput(event.target.value)}
              />
              <span>M</span>
            </div>
          </label>
          <label className="field-block">
            <span className="field-label">掉率数值 <small>%，可选</small></span>
            <div className="input-with-suffix">
              <input
                aria-label="装备方案掉率数值"
                inputMode="decimal"
                placeholder="例如 180.5"
                value={dropInput}
                onChange={(event) => setDropInput(event.target.value)}
              />
              <span>%</span>
            </div>
          </label>
        </div>
        <label className="field-block">
          <span className="field-label">默认备注 <small>保存后会一直带在方案里</small></span>
          <textarea
            aria-label="装备方案备注"
            rows={3}
            maxLength={500}
            placeholder="例如：掉率装，三件掉率饰品；或本周活动加成…"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        <div className="formula-note">
          <Icon name="info" size={16} />
          <span>
            这里保存的是方案默认值。已经开始计时或已经记录的局保留创建时的快照，不会被这里覆盖。
          </span>
        </div>
        {error && <div className="inline-error" role="alert">{error}</div>}
      </form>
    </Modal>
  );
}

function LiveRunCard({ session }: { session: SessionView }) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setTick(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  const started = Date.parse(session.startedAt);
  const elapsedSeconds = Math.max(0, Math.floor((tick - started) / 1000));
  return (
    <section className="live-card">
      <div className="live-card-head">
        <div>
          <div className="eyebrow light">NOW TIMING · TOWER</div>
          <h2>{sessionTitle(session)}</h2>
        </div>
        <span className="live-badge">
          <span className="live-pulse" /> 正在计时
        </span>
      </div>
      <div className="live-card-body">
        <div className="live-time">
          <strong>{formatClock(elapsedSeconds)}</strong>
          <span>已用时间</span>
        </div>
        <div className="live-progress">
          <div className="live-progress-label">
            <span>开始于 {formatShortDateTime(session.startedAt)}</span>
            <strong>手动结束</strong>
          </div>
          <div className="live-progress-foot">
            <span>爬塔计时不设时长上限</span>
            <span>取整 {session.roundingStepSeconds} 秒</span>
            <span>{session.loadout?.name ?? '未选择装备方案'}</span>
          </div>
        </div>
        <a className="button button-light" href={`#/session/${session.id}`}>
          打开当前记录
          <Icon name="chevronRight" size={17} />
        </a>
      </div>
    </section>
  );
}
