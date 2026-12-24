import { useEffect, useId, useRef, useState } from 'react';
import type { ForgeEquipmentView } from '../../shared/forge.ts';
import { Icon } from '../icons.tsx';
import { ForgeEquipmentAvatar } from './ForgeEquipmentAvatar.tsx';

/**
 * 装备下拉：图标 + 中文名称，沿用 ResourceSelect 的主题色高亮与键盘交互。
 */
export function ForgeEquipmentSelect({
  equipment,
  value,
  onChange,
  disabled,
  ariaLabel,
}: {
  equipment: ForgeEquipmentView[];
  value: string;
  onChange: (equipmentId: string) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const selectedIndex = equipment.findIndex((item) => item.id === value);
  const selected = selectedIndex >= 0 ? equipment[selectedIndex]! : null;
  const [activeIndex, setActiveIndex] = useState(selectedIndex >= 0 ? selectedIndex : 0);
  const optionId = (index: number) => `${id}-option-${index}`;

  useEffect(() => {
    if (!open) return;
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex, equipment.length, id]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open, selectedIndex]);

  function choose(index: number) {
    const item = equipment[index];
    if (!item) return;
    onChange(item.id);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function move(step: number) {
    if (equipment.length === 0) return;
    if (!open) {
      setOpen(true);
      setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
      return;
    }
    setActiveIndex((current) =>
      Math.max(0, Math.min(equipment.length - 1, current + step)),
    );
  }

  return (
    <div className="resource-select forge-equipment-select" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="resource-select-trigger"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        aria-activedescendant={open ? optionId(activeIndex) : undefined}
        disabled={disabled || equipment.length === 0}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            move(1);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            move(-1);
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (open) choose(activeIndex);
            else setOpen(true);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            setOpen(false);
          } else if (event.key === 'Tab') {
            setOpen(false);
          }
        }}
      >
        <span className="resource-select-value">
          {selected ? (
            <>
              <ForgeEquipmentAvatar name={selected.name} image={selected.image} size={24} />
              <span className="resource-select-option-label">{selected.name}</span>
            </>
          ) : (
            <span className="resource-select-placeholder">没有可用装备</span>
          )}
        </span>
        <span className={`resource-select-caret${open ? ' is-open' : ''}`}>
          <Icon name="chevronRight" size={16} />
        </span>
      </button>
      {open && equipment.length > 0 && (
        <div
          id={`${id}-listbox`}
          className="resource-select-list forge-equipment-options"
          role="listbox"
          aria-label={ariaLabel}
          tabIndex={-1}
        >
          {equipment.map((item, index) => {
            const selectedOption = item.id === value;
            return (
              <div
                key={item.id}
                id={optionId(index)}
                role="option"
                aria-label={item.name}
                aria-selected={selectedOption}
                className={`resource-select-option forge-equipment-option${
                  index === activeIndex ? ' is-active' : ''
                }${selectedOption ? ' is-selected' : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(index)}
              >
                <ForgeEquipmentAvatar name={item.name} image={item.image} size={30} />
                <span className="resource-select-option-label">{item.name}</span>
                {item.isCustom && <small className="forge-option-tag">自定义</small>}
                {selectedOption && <Icon name="check" size={14} />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
