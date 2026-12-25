import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type {
  CatalogResponse,
  ResourceView,
  SessionView,
} from '../../shared/types.ts';
import { api, errorMessage } from '../api.ts';
import { Icon } from '../icons.tsx';
import { Modal, useToast } from '../ui.tsx';
import { ResourceIcon } from './ResourceIcon.tsx';
import { normalizeCountInput } from '../utils.ts';
import {
  formatQuantity,
  lootKey,
  resourcesForSession,
  type LootFormValues,
} from '../loot.ts';

interface LootEditorProps {
  session: SessionView;
  catalog: CatalogResponse;
  values: LootFormValues;
  setValues: Dispatch<SetStateAction<LootFormValues>>;
  editable: boolean;
  onDirty: () => void;
  refreshCatalog: () => Promise<CatalogResponse>;
  /** 由服务端差值推导的掉落行（如索尔艾尔达碎片）不由本编辑器直接填写。 */
  excludeResourceIds?: string[];
}

export function LootEditor({
  session,
  catalog,
  values,
  setValues,
  editable,
  onDirty,
  refreshCatalog,
  excludeResourceIds,
}: LootEditorProps) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [showHiddenManager, setShowHiddenManager] = useState(false);
  const [visibilityBusy, setVisibilityBusy] = useState(false);
  const [visibilityError, setVisibilityError] = useState<string | null>(null);
  const hiddenIds = useMemo(
    () => new Set(catalog.settings.hiddenResourceIds),
    [catalog.settings.hiddenResourceIds],
  );
  const hiddenResources = useMemo(
    () =>
      catalog.resources
        .filter((resource) => hiddenIds.has(resource.id))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [catalog.resources, hiddenIds],
  );
  const resources = useMemo(
    () => {
      const excluded = new Set(excludeResourceIds ?? []);
      return resourcesForSession(session, catalog).filter(
        (resource) => !hiddenIds.has(resource.id) && !excluded.has(resource.id),
      );
    },
    [session, catalog, hiddenIds, excludeResourceIds],
  );
  const categoryNames = useMemo(
    () => new Map(catalog.categories.map((category) => [category.id, category.name])),
    [catalog.categories],
  );
  const needle = search.trim().toLowerCase();
  const visible = resources.filter((resource) => {
    if (!needle) return true;
    return (
      resource.name.toLowerCase().includes(needle) ||
      resource.aliases.toLowerCase().includes(needle) ||
      (categoryNames.get(resource.category) ?? '').includes(needle)
    );
  });

  function setValue(key: string, value: string) {
    setValues((current) => ({ ...current, [key]: normalizeCountInput(value) }));
    onDirty();
  }

  function clearResource(resource: ResourceView) {
    setValues((current) => {
      const next = { ...current };
      if (resource.variants.length > 0) {
        for (const variant of resource.variants) {
          delete next[lootKey(resource.id, variant.id)];
        }
      } else {
        delete next[lootKey(resource.id)];
      }
      return next;
    });
    onDirty();
  }

  function markZero(resource: ResourceView) {
    setValues((current) => {
      const next = { ...current };
      if (resource.variants.length > 0) {
        for (const variant of resource.variants) {
          next[lootKey(resource.id, variant.id)] = '0';
        }
      } else {
        next[lootKey(resource.id)] = '0';
      }
      return next;
    });
    onDirty();
  }

  async function saveVisibility(
    nextIds: string[],
    message: string,
  ): Promise<boolean> {
    if (visibilityBusy) return false;
    setVisibilityBusy(true);
    setVisibilityError(null);
    try {
      await api('/api/settings/visibility', {
        method: 'PATCH',
        body: { hiddenResourceIds: nextIds },
      });
      await refreshCatalog();
      toast(message);
      return true;
    } catch (caught) {
      const messageText = errorMessage(caught);
      setVisibilityError(messageText);
      toast(messageText, 'error');
      return false;
    } finally {
      setVisibilityBusy(false);
    }
  }

  async function hideResource(resource: ResourceView) {
    if (visibilityBusy || hiddenIds.has(resource.id)) return;
    const hadValue = hasValue(resource);
    const dropCurrentValue = editable && hadValue;
    const saved = await saveVisibility(
      [...catalog.settings.hiddenResourceIds, resource.id],
      dropCurrentValue
        ? `已隐藏“${resource.name}”的统计；保存本局后，这条记录不会写入。`
        : `已隐藏“${resource.name}”的统计。`,
    );
    if (saved && dropCurrentValue) clearResource(resource);
  }

  async function restoreResource(resource: ResourceView) {
    const saved = await saveVisibility(
      catalog.settings.hiddenResourceIds.filter((id) => id !== resource.id),
      `已恢复显示“${resource.name}”。`,
    );
    if (saved && hiddenResources.length <= 1) setShowHiddenManager(false);
  }

  async function restoreAllResources() {
    const saved = await saveVisibility([], '已恢复全部隐藏项。');
    if (saved) setShowHiddenManager(false);
  }

  function hasValue(resource: ResourceView): boolean {
    if (resource.variants.length > 0) {
      return resource.variants.some(
        (variant) => (values[lootKey(resource.id, variant.id)] ?? '').trim() !== '',
      );
    }
    return (values[lootKey(resource.id)] ?? '').trim() !== '';
  }

  return (
    <div className="loot-editor">
      <div className="loot-toolbar">
        <div>
          <h3>{session.activity === 'hunt' ? '本批总掉落' : '本局掉落'}</h3>
          <p className="helper-text">
            空白 = 尚未记录，输入 0 才是明确零产出。
            {editable && ' Q币任一规格有内容时，其余空白规格保存为 0。'}
          </p>
        </div>
        <div className="loot-toolbar-tools">
          <button
            type="button"
            className={`hidden-manager-button${hiddenResources.length > 0 ? ' has-hidden' : ''}`}
            onClick={() => {
              setVisibilityError(null);
              setShowHiddenManager(true);
            }}
          >
            <Icon name="eyeOff" size={15} />
            已隐藏 {hiddenResources.length} 项 / 显示管理
          </button>
          <label className="search-box compact">
            <Icon name="search" size={17} />
            <input
              aria-label="搜索物品"
              placeholder="搜索物品或别名"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>
      </div>
      {visibilityError && !showHiddenManager && (
        <div className="inline-error" role="alert">{visibilityError}</div>
      )}

      {visible.length === 0 ? (
        <div className="loot-empty">
          {resources.length === 0 && hiddenResources.length > 0
            ? '本局没有可显示的道具，可用上方“显示管理”恢复。'
            : '没有找到匹配的物品。'}
        </div>
      ) : (
        <div className="loot-list">
          {visible.map((resource) => {
            const filled = hasValue(resource);
            const isQcoin = resource.variants.length > 0;
            return (
              <div
                className={`loot-row${filled ? ' has-value' : ''}`}
                key={resource.id}
              >
                <ResourceIcon resource={resource} size={34} className="loot-icon" />
                <div className="loot-identity">
                  <div className="loot-name-line">
                    <span className="loot-name">{resource.name}</span>
                    {editable &&
                      (filled ? (
                        <button
                          className="text-action subtle"
                          title="清除这一项（保存后生效）"
                          onClick={() => clearResource(resource)}
                        >
                          清空
                        </button>
                      ) : (
                        <button
                          className="text-action subtle"
                          title="明确记录这一项为零"
                          onClick={() => markZero(resource)}
                        >
                          记为 0
                        </button>
                      ))}
                    <button
                      className="text-action subtle loot-hide-action"
                      title="之后不再显示或统计这个道具"
                      aria-label={`隐藏 ${resource.name} 统计`}
                      onClick={() => void hideResource(resource)}
                      disabled={visibilityBusy}
                    >
                      隐藏统计
                    </button>
                  </div>
                  <div className="loot-meta">
                    <span>{categoryNames.get(resource.category) ?? '其他'}</span>
                    {!resource.active && <span>已归档</span>}
                  </div>
                </div>
                <div className="loot-quantities">
                  {editable ? (
                    isQcoin ? (
                      <div className="qcoin-inputs">
                        {resource.variants.map((variant) => (
                          <label className="qty-field small" key={variant.id}>
                            <span className="variant-label">
                              {variant.icon && (
                                <img
                                  src={`/item-icons/${variant.icon}`}
                                  alt=""
                                  width={20}
                                  height={20}
                                />
                              )}
                              {variant.label}
                            </span>
                            <input
                              aria-label={`${resource.name} ${variant.label}`}
                              inputMode="numeric"
                              autoComplete="off"
                              placeholder="—"
                              value={values[lootKey(resource.id, variant.id)] ?? ''}
                              onChange={(event) =>
                                setValue(
                                  lootKey(resource.id, variant.id),
                                  event.target.value,
                                )
                              }
                            />
                          </label>
                        ))}
                      </div>
                    ) : (
                      <label className="qty-field">
                        <span className="sr-only">{resource.name} 数量</span>
                        <input
                          aria-label={`${resource.name} 数量`}
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder="未记录"
                          value={values[lootKey(resource.id)] ?? ''}
                          onChange={(event) =>
                            setValue(lootKey(resource.id), event.target.value)
                          }
                        />
                      </label>
                    )
                  ) : isQcoin ? (
                    <ReadOnlyQcoin session={session} resourceId={resource.id} />
                  ) : (
                    <ReadOnlyQuantity session={session} resourceId={resource.id} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {showHiddenManager && (
        <Modal
          open
          title="已隐藏的道具"
          eyebrow="隐藏统计"
          onClose={() => setShowHiddenManager(false)}
          footer={
            <>
              <button
                type="button"
                className="button button-quiet"
                onClick={() => setShowHiddenManager(false)}
              >
                关闭
              </button>
              <button
                type="button"
                className="button button-primary"
                disabled={visibilityBusy || hiddenResources.length === 0}
                onClick={() => void restoreAllResources()}
              >
                全部恢复
              </button>
            </>
          }
        >
          <p className="modal-lead">
            隐藏只影响后续显示和统计，不删除数据库里的历史记录。恢复显示后，旧局的记录会重新出现；Q币按整条道具一起恢复。
          </p>
          {visibilityError && <div className="inline-error" role="alert">{visibilityError}</div>}
          {hiddenResources.length === 0 ? (
            <div className="hidden-manager-empty">当前没有被隐藏的道具。</div>
          ) : (
            <div className="hidden-manager-list">
              {hiddenResources.map((resource) => (
                <div className="hidden-manager-row" key={resource.id}>
                  <ResourceIcon resource={resource} size={32} />
                  <div className="hidden-manager-copy">
                    <strong>{resource.name}</strong>
                    <small>{categoryNames.get(resource.category) ?? '其他'}</small>
                  </div>
                  <button
                    type="button"
                    className="button button-quiet"
                    aria-label={`恢复显示 ${resource.name}`}
                    disabled={visibilityBusy}
                    onClick={() => void restoreResource(resource)}
                  >
                    恢复显示
                  </button>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}

function ReadOnlyQuantity({
  session,
  resourceId,
}: {
  session: SessionView;
  resourceId: string;
}) {
  const line = session.loot.find((item) => item.resourceId === resourceId);
  if (!line) return <span className="unrecorded">— 未记录</span>;
  return (
    <span className="readonly-number">
      {formatQuantity(line.quantity)}
      {line.quantity === 0 && <small>已确认零产出</small>}
    </span>
  );
}

function ReadOnlyQcoin({
  session,
  resourceId,
}: {
  session: SessionView;
  resourceId: string;
}) {
  const lines = session.loot.filter((item) => item.resourceId === resourceId);
  const dismantled = session.dismantledQcoin ?? 0;
  if (lines.length === 0 && dismantled === 0) {
    return <span className="unrecorded">— 未记录</span>;
  }
  const total =
    lines.reduce((sum, item) => sum + item.normalizedQuantity, 0) + dismantled;
  return (
    <div className="readonly-qcoin">
      <strong>合计 {formatQuantity(total)} Q币</strong>
    </div>
  );
}
