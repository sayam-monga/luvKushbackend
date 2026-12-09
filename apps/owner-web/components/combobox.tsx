'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useDebounce } from '@/lib/use-debounce';
import { cn, Spinner } from './ui';

export interface ComboboxProps<T> {
  queryKey: string;
  fetcher: (search: string) => Promise<T[]>;
  getKey: (item: T) => string;
  render: (item: T) => React.ReactNode;
  /** Text shown in the input once something is selected */
  selectedLabel?: string;
  onSelect: (item: T) => void;
  /** Called on Enter when nothing in the list is highlighted (e.g. barcode lookup). Return true if handled. */
  onEnterUnmatched?: (text: string) => Promise<boolean> | boolean;
  placeholder?: string;
  autoFocus?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
  className?: string;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
  /** Empty-results hint */
  emptyText?: string;
}

export function Combobox<T>({
  queryKey, fetcher, getKey, render, selectedLabel, onSelect, onEnterUnmatched, placeholder, autoFocus, inputRef,
  className, invalid, disabled, id, emptyText = 'No matches',
}: ComboboxProps<T>) {
  const [text, setText] = useState(selectedLabel ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const editing = open && text !== (selectedLabel ?? '');
  const search = useDebounce(editing ? text.trim() : '', 200);

  useEffect(() => {
    if (!open) setText(selectedLabel ?? '');
  }, [selectedLabel, open]);

  const q = useQuery({
    queryKey: [queryKey, 'combobox', search],
    queryFn: () => fetcher(search),
    enabled: open,
    staleTime: 60_000,
  });
  const items = q.data ?? [];

  useEffect(() => setActive(0), [search]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const choose = (item: T) => {
    onSelect(item);
    setOpen(false);
  };

  const onKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(items.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      if (!open && !editing) return; // let Enter bubble (e.g. "add row") when nothing is being searched
      e.preventDefault();
      e.stopPropagation();
      const raw = text.trim();
      if (raw && search !== raw) {
        // Typed (or scanned) faster than the debounced search: resolve against what is in the box now,
        // never against a stale list. Exact code first (barcode scanners), then a name/SKU search.
        setBusy(true);
        try {
          if (onEnterUnmatched && !/\s/.test(raw) && (await onEnterUnmatched(raw))) {
            setOpen(false);
            return;
          }
          const fresh = await fetcher(raw);
          if (fresh[0]) choose(fresh[0]);
        } finally {
          setBusy(false);
        }
        return;
      }
      if (items[active]) {
        choose(items[active]);
      } else if (onEnterUnmatched && raw) {
        setBusy(true);
        try {
          if (await onEnterUnmatched(raw)) setOpen(false);
        } finally {
          setBusy(false);
        }
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
      setText(selectedLabel ?? '');
    } else if (e.key === 'Tab') {
      if (open && editing && items[active]) choose(items[active]);
      setOpen(false);
    }
  };

  return (
    <div className={cn('relative', className)} ref={wrapRef}>
      <input
        id={id}
        ref={inputRef}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={invalid}
        autoComplete="off"
        autoFocus={autoFocus}
        disabled={disabled}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={(e) => {
          e.target.select();
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className={cn(
          'block h-9 w-full rounded-md border border-zinc-300 bg-white px-2.5 pr-7 text-sm text-zinc-900 placeholder:text-zinc-400',
          'focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/15',
          invalid && 'border-red-400',
        )}
      />
      {(q.isFetching || busy) && open && <Spinner className="absolute right-2 top-2.5 h-4 w-4 text-zinc-400" />}
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-40 mt-1 max-h-72 w-full min-w-[18rem] overflow-y-auto rounded-md border border-zinc-200 bg-white py-1 shadow-pop"
        >
          {q.isError && <li className="px-3 py-2 text-xs text-red-600">Could not load results</li>}
          {!q.isError && !q.isLoading && items.length === 0 && <li className="px-3 py-2 text-xs text-zinc-500">{emptyText}</li>}
          {q.isLoading && <li className="px-3 py-2 text-xs text-zinc-500">Searching…</li>}
          {items.map((item, i) => (
            <li
              key={getKey(item)}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(item);
              }}
              className={cn('cursor-pointer px-3 py-1.5 text-sm', i === active ? 'bg-zinc-100' : '')}
            >
              {render(item)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
