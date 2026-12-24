import { useState } from 'react';
import type { ResourceScope } from '../../shared/domain.ts';
import type {
  CatalogResponse,
  ModeView,
  ResourceView,
  SceneView,
} from '../../shared/types.ts';
import { api, errorMessage } from '../api.ts';
import { Icon } from '../icons.tsx';
import { ResourceIcon } from '../components/ResourceIcon.tsx';
import { Modal, useToast } from '../ui.tsx';

interface Props {
  catalog: CatalogResponse;
  refreshCatalog: () => Promise<CatalogResponse>;
}

type ResourceModalState =
  | { mode: 'create' }
  | { mode: 'edit'; resource: ResourceView };

type NameModalState =
  | { kind: 'scene'; mode: 'create' }
  | { kind: 'scene'; mode: 'edit'; item: SceneView }
  | { kind: 'mode'; mode: 'create' }
  | { kind: 'mode'; mode: 'edit'; item: ModeView };

export function CatalogPage({ catalog, refreshCatalog }: Props) {
  const toast = useToast();
  const [tab, setTab] = useState<'resources' | 'structure'>('resources');
  const [resourceModal, setResourceModal] = useState<ResourceModalState | null>(null);
  const [nameModal, setNameModal] = useState<NameModalState | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const categories = new Map(
    catalog.categories.map((category) => [category.id, category.name]),
  );

  async function toggleResource(resource: ResourceView) {
    if (
      resource.active &&
      !window.confirm(
        `归档“${resource.name}”？它不会再出现在新一局的录入表中，历史记录不受影响。`,
      )
    ) {
      return;
    }
    setBusyId(resource.id);
    try {
      await api(`/api/resources/${encodeURIComponent(resource.id)}`, {
        method: 'PATCH',
        body: { active: !resource.active },
      });
      await refreshCatalog();
      toast(resource.active ? '已归档，历史记录仍会保留。' : '已重新启用。');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function toggleStructure(
    kind: 'scene' | 'mode',
    item: SceneView | ModeView,
  ) {
    if (
      item.active &&
      !window.confirm(
        `归档“${item.name}”？它不会再出现在新一局的选择中，历史记录不受影响。`,
      )
    ) {
      return;
    }
    setBusyId(item.id);
    try {
      await api(`/api/${kind === 'scene' ? 'scenes' : 'modes'}/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        body: { active: !item.active },
      });
      await refreshCatalog();
      toast(item.active ? '已归档，历史记录仍会保留。' : '已重新启用。');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="page catalog-page">
      <header className="page-heading">
        <div>
          <div className="eyebrow">CATALOGUE</div>
          <h1>你的战利品清单。</h1>
          <p>物品、适用活动和刷怪场景都由这里决定。以后新增道具，不用改程序。</p>
        </div>
        {tab === 'resources' && (
          <button
            className="button button-primary"
            onClick={() => setResourceModal({ mode: 'create' })}
          >
            <Icon name="plus" size={17} /> 新增物品
          </button>
        )}
      </header>

      <div className="catalog-tabs" role="tablist" aria-label="目录类型">
        <button
          role="tab"
          aria-selected={tab === 'resources'}
          className={tab === 'resources' ? 'active' : undefined}
          onClick={() => setTab('resources')}
        >
          <Icon name="catalog" size={18} /> 物品目录
          <span>{catalog.resources.length}</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === 'structure'}
          className={tab === 'structure' ? 'active' : undefined}
          onClick={() => setTab('structure')}
        >
          <Icon name="settings" size={18} /> 场景与模式
          <span>{catalog.scenes.length + catalog.modes.length}</span>
        </button>
      </div>

      {tab === 'resources' ? (
        <>
          <div className="catalog-tip">
            <Icon name="info" size={17} />
            <p>
              空白不等于零。目录决定新局可以录入哪些物品；已归档的物品从新局中隐藏，
              但旧记录中已有的行仍保留并可查看。改名不会改变历史快照里的名称。
            </p>
          </div>
          <div className="table-card">
            <div className="table-scroll">
              <table className="catalog-table">
                <thead>
                  <tr>
                    <th>物品</th>
                    <th>分类</th>
                    <th>适用活动</th>
                    <th>规格</th>
                    <th>状态</th>
                    <th><span className="sr-only">操作</span></th>
                  </tr>
                </thead>
                <tbody>
                  {catalog.resources.map((resource) => (
                    <tr key={resource.id} className={resource.active ? undefined : 'row-archived'}>
                      <td>
                        <div className="catalog-name">
                          <ResourceIcon resource={resource} size={34} className="catalog-icon" />
                          <div>
                            <strong>{resource.name}</strong>
                            {resource.aliases && (
                              <small>{resource.aliases}</small>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>{categories.get(resource.category) ?? '其他'}</td>
                      <td>
                        <div className="scope-badges">
                          {resource.scopes.map((scope) => (
                            <span key={scope}>
                              {scope === 'hunt' ? '刷怪' : scope === 'tower' ? '爬塔' : 'BOSS'}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>
                        {resource.variants.length > 0 ? (
                          <div className="variant-badges">
                            {resource.variants.map((variant) => (
                              <span key={variant.id}>{variant.label}</span>
                            ))}
                            <small>按面额折算</small>
                          </div>
                        ) : (
                          <span className="muted-number">单一规格</span>
                        )}
                      </td>
                      <td>
                        <span className={`active-badge${resource.active ? ' on' : ''}`}>
                          <span /> {resource.active ? '启用中' : '已归档'}
                        </span>
                      </td>
                      <td>
                        <div className="table-actions">
                          <button
                            className="icon-button"
                            title="编辑物品"
                            aria-label={`编辑 ${resource.name}`}
                            onClick={() =>
                              setResourceModal({ mode: 'edit', resource })
                            }
                          >
                            <Icon name="edit" size={17} />
                          </button>
                          <button
                            className="text-action subtle"
                            disabled={busyId === resource.id}
                            onClick={() => void toggleResource(resource)}
                          >
                            {resource.active ? '归档' : '启用'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="catalog-footnote">
            <span>预置 {catalog.resources.length} 种物品，其中 Q币有三种规格。</span>
            <span>需要更多掉落时，直接新增并选择适用活动即可。</span>
          </div>
        </>
      ) : (
        <StructureCatalog
          catalog={catalog}
          busyId={busyId}
          onAdd={(kind) => setNameModal({ kind, mode: 'create' })}
          onEdit={(kind, item) => setNameModal({ kind, mode: 'edit', item })}
          onToggle={(kind, item) => void toggleStructure(kind, item)}
        />
      )}

      {resourceModal && (
        <ResourceDialog
          state={resourceModal}
          catalog={catalog}
          onClose={() => setResourceModal(null)}
          onSaved={async () => {
            await refreshCatalog();
            setResourceModal(null);
          }}
        />
      )}
      {nameModal && (
        <NameDialog
          state={nameModal}
          onClose={() => setNameModal(null)}
          onSaved={async () => {
            await refreshCatalog();
            setNameModal(null);
          }}
        />
      )}
    </div>
  );
}

function ResourceDialog({
  state,
  catalog,
  onClose,
  onSaved,
}: {
  state: ResourceModalState;
  catalog: CatalogResponse;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const editing = state.mode === 'edit' ? state.resource : null;
  const [name, setName] = useState(editing?.name ?? '');
  const [category, setCategory] = useState(editing?.category ?? 'other');
  const [aliases, setAliases] = useState(editing?.aliases ?? '');
  const [scopes, setScopes] = useState<ResourceScope[]>(
    editing?.scopes ? [...editing.scopes] : ['hunt', 'tower'],
  );
  const [active, setActive] = useState(editing?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function toggleScope(scope: ResourceScope) {
    setScopes((current) =>
      current.includes(scope)
        ? current.filter((value) => value !== scope)
        : [...current, scope],
    );
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('请填写物品名称。');
      return;
    }
    if (scopes.length === 0) {
      setError('请至少选择一个适用活动。');
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        await api(`/api/resources/${encodeURIComponent(editing.id)}`, {
          method: 'PATCH',
          body: { name, category, aliases, scopes, active },
        });
        toast('物品已更新。');
      } else {
        await api('/api/resources', {
          method: 'POST',
          body: { name, category, aliases, scopes },
        });
        toast('新物品已加入目录。');
      }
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
      title={editing ? `编辑“${editing.name}”` : '新增物品'}
      eyebrow="RESOURCE CATALOGUE"
      onClose={onClose}
      footer={
        <>
          <button className="button button-quiet" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            className="button button-primary"
            type="submit"
            form="resource-form"
            disabled={busy}
          >
            <Icon name="save" size={17} /> {busy ? '正在保存…' : '保存物品'}
          </button>
        </>
      }
    >
      <form id="resource-form" className="dialog-form" onSubmit={save}>
        <label className="field-block">
          <span className="field-label">物品名称 <em>必填</em></span>
          <input
            aria-label="物品名称"
            type="text"
            maxLength={80}
            autoFocus
            placeholder="例如：Quanah Eternal Armor Box"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </label>
        <div className="dialog-grid">
          <label className="field-block">
            <span className="field-label">分类</span>
            <select
              aria-label="物品分类"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              {catalog.categories.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <div className="field-block">
            <span className="field-label">适用活动 <em>至少一个</em></span>
            <div className="scope-checkboxes">
              <label className="check-chip">
                <input
                  type="checkbox"
                  checked={scopes.includes('hunt')}
                  onChange={() => toggleScope('hunt')}
                />
                <span><Icon name="sword" size={15} /> 刷怪</span>
              </label>
              <label className="check-chip">
                <input
                  type="checkbox"
                  checked={scopes.includes('tower')}
                  onChange={() => toggleScope('tower')}
                />
                <span><Icon name="tower" size={15} /> 爬塔</span>
              </label>
              <label className="check-chip">
                <input
                  type="checkbox"
                  checked={scopes.includes('boss')}
                  onChange={() => toggleScope('boss')}
                />
                <span><Icon name="spark" size={15} /> BOSS</span>
              </label>
            </div>
          </div>
        </div>
        <label className="field-block">
          <span className="field-label">搜索别名 <small>可选</small></span>
          <input
            aria-label="搜索别名"
            type="text"
            maxLength={300}
            placeholder="用空格隔开中文、英文或其他常用叫法"
            value={aliases}
            onChange={(event) => setAliases(event.target.value)}
          />
        </label>
        {editing?.kind === 'qcoin' && (
          <div className="formula-note">
            <Icon name="info" size={16} />
            <span>
              Q币的单颗、×10、×100规格和折算面额是固定的；这里可以改名称、别名和适用活动。
            </span>
          </div>
        )}
        {!editing && (
          <div className="formula-note">
            <Icon name="info" size={16} />
            <span>新增物品默认是普通计数物品，使用单一规格，数量记录为非负整数。</span>
          </div>
        )}
        {editing && (
          <label className="toggle-line">
            <input
              type="checkbox"
              checked={active}
              onChange={(event) => setActive(event.target.checked)}
            />
            <span>
              <strong>在新局中启用</strong>
              <small>取消勾选等于归档，不会删除历史记录。</small>
            </span>
          </label>
        )}
        {error && <div className="inline-error" role="alert">{error}</div>}
      </form>
    </Modal>
  );
}

function StructureCatalog({
  catalog,
  busyId,
  onAdd,
  onEdit,
  onToggle,
}: {
  catalog: CatalogResponse;
  busyId: string | null;
  onAdd: (kind: 'scene' | 'mode') => void;
  onEdit: (kind: 'scene' | 'mode', item: SceneView | ModeView) => void;
  onToggle: (kind: 'scene' | 'mode', item: SceneView | ModeView) => void;
}) {
  return (
    <div className="structure-grid">
      <StructureList
        title="刷怪场景"
        eyebrow="STAGES"
        description="场景就是刷怪区编号。改名或归档不会改写历史记录。"
        icon="sword"
        items={catalog.scenes}
        kind="scene"
        busyId={busyId}
        onAdd={onAdd}
        onEdit={onEdit}
        onToggle={onToggle}
      />
      <StructureList
        title="刷怪模式"
        eyebrow="PARTY MODES"
        description="定义单刷、组队或带人的记录标签。每一局选择一个。"
        icon="catalog"
        items={catalog.modes}
        kind="mode"
        busyId={busyId}
        onAdd={onAdd}
        onEdit={onEdit}
        onToggle={onToggle}
      />
    </div>
  );
}

function StructureList({
  title,
  eyebrow,
  description,
  icon,
  items,
  kind,
  busyId,
  onAdd,
  onEdit,
  onToggle,
}: {
  title: string;
  eyebrow: string;
  description: string;
  icon: 'sword' | 'catalog';
  items: (SceneView | ModeView)[];
  kind: 'scene' | 'mode';
  busyId: string | null;
  onAdd: (kind: 'scene' | 'mode') => void;
  onEdit: (kind: 'scene' | 'mode', item: SceneView | ModeView) => void;
  onToggle: (kind: 'scene' | 'mode', item: SceneView | ModeView) => void;
}) {
  return (
    <section className="card structure-card">
      <header className="structure-head">
        <div className="structure-icon">
          <Icon name={icon} size={21} />
        </div>
        <div>
          <div className="eyebrow">{eyebrow}</div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <button className="button button-quiet" onClick={() => onAdd(kind)}>
          <Icon name="plus" size={16} /> 添加
        </button>
      </header>
      <ul className="structure-list">
        {items.map((item) => (
          <li key={item.id} className={item.active ? undefined : 'archived'}>
            <span className="structure-number">
              {String(items.indexOf(item) + 1).padStart(2, '0')}
            </span>
            <strong>{item.name}</strong>
            <span className={`active-badge${item.active ? ' on' : ''}`}>
              <span /> {item.active ? '启用中' : '已归档'}
            </span>
            <div className="structure-actions">
              <button
                className="icon-button"
                title="重命名"
                aria-label={`编辑 ${item.name}`}
                onClick={() => onEdit(kind, item)}
              >
                <Icon name="edit" size={16} />
              </button>
              <button
                className="text-action subtle"
                disabled={busyId === item.id}
                onClick={() => onToggle(kind, item)}
              >
                {item.active ? '归档' : '启用'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NameDialog({
  state,
  onClose,
  onSaved,
}: {
  state: NameModalState;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const editing = state.mode === 'edit' ? state.item : null;
  const [name, setName] = useState(editing?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const label = state.kind === 'scene' ? '场景' : '模式';

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError(`请填写${label}名称。`);
      return;
    }
    setBusy(true);
    setError(null);
    const base = state.kind === 'scene' ? '/api/scenes' : '/api/modes';
    try {
      if (editing) {
        await api(`${base}/${encodeURIComponent(editing.id)}`, {
          method: 'PATCH',
          body: { name },
        });
        toast(`${label}已重命名，旧记录的详情仍保留原名快照。`);
      } else {
        await api(base, { method: 'POST', body: { name } });
        toast(`新${label}已添加。`);
      }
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
      title={editing ? `重命名${label}` : `添加${label}`}
      eyebrow={state.kind === 'scene' ? 'HUNT STAGE' : 'HUNT MODE'}
      onClose={onClose}
      footer={
        <>
          <button className="button button-quiet" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            className="button button-primary"
            type="submit"
            form="name-form"
            disabled={busy}
          >
            {busy ? '正在保存…' : '保存'}
          </button>
        </>
      }
    >
      <form id="name-form" className="dialog-form" onSubmit={save}>
        <label className="field-block">
          <span className="field-label">{label}名称 <em>必填</em></span>
          <input
            aria-label={`${label}名称`}
            type="text"
            maxLength={60}
            autoFocus
            placeholder={state.kind === 'scene' ? '例如：4-1' : '例如：四人队'}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </label>
        <p className="modal-lead">名称会用于新记录；已有记录保留创建时的名称。</p>
        {error && <div className="inline-error" role="alert">{error}</div>}
      </form>
    </Modal>
  );
}
