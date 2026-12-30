'use client';

import React, {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useId,
  useCallback,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  icon?: React.ReactNode;
  color?: string;
  description?: string;
  /** Optional extra text included when filtering with search. */
  searchText?: string;
}

export interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  /** Optional className for the outer wrapper when `required` or `name` is set. */
  containerClassName?: string;
  menuClassName?: string;
  /** Minimum width of the floating dropdown menu in pixels. */
  minMenuWidth?: number;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  'aria-label'?: string;
  title?: string;
  /**
   * Show a search box inside the dropdown.
   * Defaults to true when there are 10 or more options.
   */
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Optional size hint for the chevron icon. */
  chevronSize?: 'sm' | 'md';
  /** Hide the chevron icon (rare; default false). */
  hideChevron?: boolean;
  /** Hide the selected option's icon in the closed trigger (still shown in menu). */
  hideSelectedIcon?: boolean;
}

interface MenuPosition {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'top' | 'bottom';
}

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export default function Select({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  className,
  containerClassName,
  menuClassName,
  minMenuWidth = 140,
  disabled = false,
  required = false,
  name,
  id,
  'aria-label': ariaLabel,
  title,
  searchable,
  searchPlaceholder = 'Search…',
  emptyText = 'No matching options',
  chevronSize = 'sm',
  hideChevron = false,
  hideSelectedIcon = false,
}: SelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [mounted, setMounted] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const typeaheadRef = useRef<{ buffer: string; timeout: ReturnType<typeof setTimeout> | null }>({
    buffer: '',
    timeout: null,
  });

  const listboxId = useId();

  useEffect(() => {
    setMounted(true);
  }, []);

  const showSearch = searchable ?? options.length >= 10;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value],
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const hay = [
        opt.label,
        opt.description,
        opt.searchText,
        typeof opt.icon === 'string' ? opt.icon : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);

  const computePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();

    // Auto-close if trigger scrolled out of view
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      setIsOpen(false);
      return;
    }

    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const margin = 8;
    const gap = 6;

    const desiredWidth = Math.min(
      Math.max(rect.width, minMenuWidth),
      viewportW - margin * 2,
    );

    let left = rect.left;
    if (left + desiredWidth > viewportW - margin) {
      left = Math.max(margin, viewportW - margin - desiredWidth);
    }
    if (left < margin) left = margin;

    const spaceBelow = viewportH - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const desiredHeight = 280;

    const openUpward = spaceBelow < 200 && spaceAbove > spaceBelow;
    const available = openUpward ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(120, Math.min(desiredHeight, available));

    if (openUpward) {
      setPosition({
        bottom: viewportH - rect.top + gap,
        left,
        width: desiredWidth,
        maxHeight,
        placement: 'top',
      });
    } else {
      setPosition({
        top: rect.bottom + gap,
        left,
        width: desiredWidth,
        maxHeight,
        placement: 'bottom',
      });
    }
  }, [minMenuWidth]);

  useIsomorphicLayoutEffect(() => {
    if (!isOpen) return;
    computePosition();
  }, [isOpen, computePosition]);

  // Reposition on scroll / resize while open
  useEffect(() => {
    if (!isOpen) return;
    const handleUpdate = () => computePosition();
    window.addEventListener('scroll', handleUpdate, true);
    window.addEventListener('resize', handleUpdate);
    return () => {
      window.removeEventListener('scroll', handleUpdate, true);
      window.removeEventListener('resize', handleUpdate);
    };
  }, [isOpen, computePosition]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isOpen]);

  // Initialize active index and focus search input when opening
  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setActiveIndex(-1);
      return;
    }

    const idx = options.findIndex((o) => o.value === value && !o.disabled);
    const firstEnabled = options.findIndex((o) => !o.disabled);
    setActiveIndex(idx >= 0 ? idx : firstEnabled);

    if (showSearch) {
      const raf = requestAnimationFrame(() => {
        searchRef.current?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isOpen, showSearch, options, value]);

  // Keep active index valid when filtering
  useEffect(() => {
    if (!isOpen) return;
    if (filteredOptions.length === 0) {
      setActiveIndex(-1);
      return;
    }
    if (
      activeIndex < 0 ||
      activeIndex >= filteredOptions.length ||
      filteredOptions[activeIndex]?.disabled
    ) {
      const next = filteredOptions.findIndex((o) => !o.disabled);
      setActiveIndex(next);
    }
  }, [filteredOptions, activeIndex, isOpen]);

  // Scroll active item into view inside the menu list
  useEffect(() => {
    if (!isOpen || activeIndex < 0 || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`,
    );
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, isOpen]);

  const closeMenu = useCallback((returnFocus = true) => {
    setIsOpen(false);
    if (returnFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus({ preventScroll: true });
      });
    }
  }, []);

  const commitOption = useCallback(
    (opt: SelectOption) => {
      if (opt.disabled) return;
      onChange(opt.value);
      closeMenu(true);
    },
    [onChange, closeMenu],
  );

  const moveActive = useCallback(
    (delta: number) => {
      const len = filteredOptions.length;
      if (len === 0) return;
      let next = activeIndex;
      for (let i = 0; i < len; i++) {
        next = (next + delta + len) % len;
        if (!filteredOptions[next]?.disabled) {
          setActiveIndex(next);
          return;
        }
      }
    },
    [filteredOptions, activeIndex],
  );

  const jumpToEdge = useCallback(
    (edge: 'start' | 'end') => {
      const len = filteredOptions.length;
      if (len === 0) return;
      if (edge === 'start') {
        const idx = filteredOptions.findIndex((o) => !o.disabled);
        if (idx >= 0) setActiveIndex(idx);
      } else {
        for (let i = len - 1; i >= 0; i--) {
          if (!filteredOptions[i]?.disabled) {
            setActiveIndex(i);
            return;
          }
        }
      }
    },
    [filteredOptions],
  );

  const handleTypeahead = useCallback(
    (char: string) => {
      const state = typeaheadRef.current;
      if (state.timeout) clearTimeout(state.timeout);
      state.buffer += char.toLowerCase();
      state.timeout = setTimeout(() => {
        state.buffer = '';
      }, 550);

      const list = isOpen ? filteredOptions : options;
      const matchIdx = list.findIndex(
        (o) => !o.disabled && o.label.toLowerCase().startsWith(state.buffer),
      );
      if (matchIdx >= 0) {
        if (isOpen) {
          setActiveIndex(matchIdx);
        } else {
          onChange(list[matchIdx].value);
        }
      }
    },
    [isOpen, filteredOptions, options, onChange],
  );

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!isOpen) setIsOpen(true);
        else moveActive(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!isOpen) setIsOpen(true);
        else moveActive(-1);
        break;
      case 'Home':
        if (isOpen) {
          e.preventDefault();
          jumpToEdge('start');
        }
        break;
      case 'End':
        if (isOpen) {
          e.preventDefault();
          jumpToEdge('end');
        }
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (!isOpen) {
          setIsOpen(true);
        } else if (activeIndex >= 0 && filteredOptions[activeIndex]) {
          commitOption(filteredOptions[activeIndex]);
        }
        break;
      case 'Escape':
        if (isOpen) {
          e.preventDefault();
          e.stopPropagation();
          closeMenu(true);
        }
        break;
      case 'Tab':
        if (isOpen) setIsOpen(false);
        break;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          handleTypeahead(e.key);
        }
        break;
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        moveActive(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        moveActive(-1);
        break;
      case 'Enter':
        e.preventDefault();
        if (activeIndex >= 0 && filteredOptions[activeIndex]) {
          commitOption(filteredOptions[activeIndex]);
        }
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
        break;
      case 'Tab':
        setIsOpen(false);
        break;
      default:
        break;
    }
  };

  // Cleanup typeahead timer on unmount
  useEffect(() => {
    const state = typeaheadRef.current;
    return () => {
      if (state.timeout) clearTimeout(state.timeout);
    };
  }, []);

  const showPlaceholder = !selectedOption;
  const triggerLabel = selectedOption ? selectedOption.label : placeholder;

  const button = (
    <button
      ref={triggerRef}
      id={id}
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      aria-expanded={isOpen}
      aria-controls={isOpen ? listboxId : undefined}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      onClick={() => {
        if (!disabled) setIsOpen((prev) => !prev);
      }}
      onKeyDown={handleTriggerKeyDown}
      className={twMerge(
        clsx(
          'flex items-center justify-between gap-1.5 text-left cursor-pointer transition-all select-none',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          'focus:outline-none',
          isOpen && 'ring-1 ring-blue-500/40',
        ),
        className,
      )}
    >
      <span className="flex items-center gap-1.5 min-w-0 flex-1">
        {selectedOption?.color && (
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: selectedOption.color }}
          />
        )}
        {!hideSelectedIcon && selectedOption?.icon && (
          <span className="shrink-0 leading-none flex items-center">
            {selectedOption.icon}
          </span>
        )}
        <span
          className={clsx(
            'truncate',
            showPlaceholder && 'text-gray-400',
          )}
        >
          {triggerLabel}
        </span>
      </span>
      {!hideChevron && (
        <ChevronDown
          className={clsx(
            'shrink-0 opacity-60 transition-transform duration-200',
            chevronSize === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5',
            isOpen && 'rotate-180 opacity-100',
          )}
        />
      )}
    </button>
  );

  const menu =
    mounted &&
    createPortal(
      <AnimatePresence>
        {isOpen && position && (
          <motion.div
            ref={menuRef}
            key="select-menu"
            initial={{
              opacity: 0,
              scale: 0.97,
              y: position.placement === 'top' ? 6 : -6,
            }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{
              opacity: 0,
              scale: 0.97,
              y: position.placement === 'top' ? 4 : -4,
            }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            style={{
              position: 'fixed',
              top: position.top,
              bottom: position.bottom,
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
              zIndex: 9999,
            }}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            className={twMerge(
              'flex flex-col bg-[#1c1c1e]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.7)] ring-1 ring-white/5 overflow-hidden',
              menuClassName,
            )}
          >
            {showSearch && (
              <div className="p-2 border-b border-white/5 shrink-0">
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 pointer-events-none" />
                  <input
                    ref={searchRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    placeholder={searchPlaceholder}
                    className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-white/[0.06] border border-white/5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500/40"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        searchRef.current?.focus();
                      }}
                      className="absolute right-2 text-gray-500 hover:text-gray-300 transition-colors"
                      aria-label="Clear search"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel}
              className="overflow-y-auto overscroll-contain p-1.5 custom-scrollbar flex-1 min-h-0"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-5 text-center text-xs text-gray-500">
                  {emptyText}
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={opt.disabled || undefined}
                      disabled={opt.disabled}
                      data-option-index={idx}
                      onMouseEnter={() => {
                        if (!opt.disabled) setActiveIndex(idx);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        commitOption(opt);
                      }}
                      className={clsx(
                        'w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-sm transition-colors cursor-pointer',
                        opt.disabled && 'opacity-40 cursor-not-allowed',
                        isSelected
                          ? 'bg-blue-500/15 text-white font-medium'
                          : isActive
                            ? 'bg-white/10 text-white'
                            : 'text-gray-300',
                      )}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        {opt.color && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: opt.color }}
                          />
                        )}
                        {opt.icon && (
                          <span className="shrink-0 leading-none flex items-center">
                            {opt.icon}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{opt.label}</span>
                          {opt.description && (
                            <span className="block truncate text-[11px] text-gray-400 font-normal">
                              {opt.description}
                            </span>
                          )}
                        </span>
                      </span>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>,
      document.body,
    );

  if (required || name) {
    return (
      <div
        className={twMerge(
          'relative',
          containerClassName ?? (className?.includes('w-full') ? 'w-full' : ''),
        )}
      >
        {button}
        <input
          type="text"
          name={name}
          value={value}
          required={required}
          disabled={disabled}
          onChange={() => {}}
          tabIndex={-1}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full opacity-0 pointer-events-none"
        />
        {menu}
      </div>
    );
  }

  return (
    <>
      {button}
      {menu}
    </>
  );
}
