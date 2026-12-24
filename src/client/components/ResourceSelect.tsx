import { useEffect, useId, useRef, useState } from 'react';
import type { ResourceView } from '../../shared/types.ts';
import { Icon } from '../icons.tsx';
import { ResourceIcon } from './ResourceIcon.tsx';

export function ResourceSelect({
  resources,
  value,
  onChange,
  ariaLabel,
  showIcon = true,
}: {
  resources: ResourceView[];
  value: string;
  onChange: (resourceId: string) => void;
  ariaLabel: string;
  showIcon?: boolean;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const selectedIndex = resources.findIndex((resource) => resource.id === value);
  const selected = selectedIndex >= 0 ? resources[selectedIndex] : null;
  const [activeIndex, setActiveIndex] = useState(
    selectedIndex >= 0 ? selectedIndex : 0,
  );
  const optionId = (index: number) => `${id}-option-${index}`;

  useEffect(() => {
    if (!open) return;
    const active = document.getElementById(optionId(activeIndex));
    active?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex, resources.length, id]);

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
    const resource = resources[index];
    if (!resource) return;
    onChange(resource.id);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function move(step: number) {
    if (resources.length === 0) return;
    if (!open) {
      setOpen(true);
      setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
      return;
    }
    setActiveIndex((current) => {
      const next = Math.max(0, Math.min(resources.length - 1, current + step));
      return next;
    });
  }

  return (
    <div className="resource-select" ref={rootRef}>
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
        disabled={resources.length === 0}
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
              {showIcon && <ResourceIcon resource={selected} size={24} />}
              <span className="resource-select-option-label">{selected.name}</span>
            </>
          ) : (
            <span className="resource-select-placeholder">没有可用物品</span>
          )}
        </span>
        <span className={`resource-select-caret${open ? ' is-open' : ''}`}>
          <Icon name="chevronRight" size={16} />
        </span>
      </button>
      {open && resources.length > 0 && (
        <div
          ref={listRef}
          id={`${id}-listbox`}
          className="resource-select-list"
          role="listbox"
          aria-label={ariaLabel}
          tabIndex={-1}
        >
          {resources.map((resource, index) => {
            const selectedOption = resource.id === value;
            return (
              <div
                key={resource.id}
                id={optionId(index)}
                role="option"
                aria-selected={selectedOption}
                className={`resource-select-option${
                  index === activeIndex ? ' is-active' : ''
                }${selectedOption ? ' is-selected' : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(index)}
              >
                {showIcon && <ResourceIcon resource={resource} size={28} />}
                <span className="resource-select-option-label">{resource.name}</span>
                {selectedOption && <Icon name="check" size={14} />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
