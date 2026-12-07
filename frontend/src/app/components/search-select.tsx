'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import styles from './search-select.module.css';

export interface SearchSelectOption {
  value: string;
  label: string;
  description?: string;
  /** Options with the same group are listed under one heading, in the order given. */
  group?: string;
}

interface SearchSelectProps {
  /** Form field name; the selected option's value is submitted under it. */
  name: string;
  options: SearchSelectOption[];
  /** Accessible label, also used as the input's label text. */
  label: string;
  /** Hide the visible label when the surrounding UI already labels the field. */
  hideLabel?: boolean;
  placeholder?: string;
  defaultValue?: string | null;
  required?: boolean;
  loading?: boolean;
  emptyText?: string;
  onChange?: (option: SearchSelectOption | null) => void;
}

function matches(option: SearchSelectOption, query: string) {
  const haystack = `${option.label} ${option.description ?? ''}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((term) => haystack.includes(term));
}

/**
 * A searchable single-select (ARIA combobox). Type to filter, use the arrow keys
 * and Enter to choose, Escape to close. The chosen value is submitted with the form
 * under `name`, so it works with plain FormData.
 */
export function SearchSelect({
  name, options, label, hideLabel, placeholder, defaultValue, required, loading, emptyText = 'No matches', onChange,
}: SearchSelectProps) {
  const id = useId();
  const listId = `${id}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedValue, setSelectedValue] = useState<string | null>(defaultValue ?? null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const selected = options.find((option) => option.value === selectedValue) ?? null;

  // Required check on the visible input, so the browser focuses it and shows its
  // message there when the form is submitted without a choice.
  useEffect(() => {
    inputRef.current?.setCustomValidity(required && !selectedValue ? 'Choose an option from the list.' : '');
  }, [required, selectedValue]);
  const filtered = useMemo(() => (editing && query ? options.filter((option) => matches(option, query)) : options), [options, editing, query]);
  const active = filtered[Math.min(activeIndex, filtered.length - 1)];

  function choose(option: SearchSelectOption | null) {
    setSelectedValue(option?.value ?? null);
    setQuery('');
    setEditing(false);
    setOpen(false);
    onChange?.(option);
  }

  function openList() {
    setOpen(true);
    setActiveIndex(Math.max(0, filtered.findIndex((option) => option.value === selectedValue)));
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return openList();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => (filtered.length ? (index + step + filtered.length) % filtered.length : 0));
    } else if (event.key === 'Enter') {
      if (open) {
        // Choose the highlighted option instead of submitting the form.
        event.preventDefault();
        if (active) choose(active);
      }
    } else if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        setOpen(false);
        setEditing(false);
        setQuery('');
      }
    }
  }

  const inputValue = editing ? query : selected?.label ?? '';

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={hideLabel ? styles.visuallyHidden : styles.label}>{label}</label>
      <div className={styles.control}>
        <input
          ref={inputRef}
          id={id}
          className={styles.input}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && active ? `${id}-option-${filtered.indexOf(active)}` : undefined}
          autoComplete="off"
          placeholder={loading ? 'Loading…' : placeholder}
          disabled={loading}
          value={inputValue}
          onChange={(event) => { setQuery(event.target.value); setEditing(true); setOpen(true); setActiveIndex(0); }}
          onFocus={openList}
          onClick={openList}
          onBlur={() => { setOpen(false); setEditing(false); setQuery(''); }}
          onKeyDown={onKeyDown}
        />
        {selected && !editing && (
          <button type="button" className={styles.clear} aria-label={`Clear ${label}`} onMouseDown={(event) => event.preventDefault()} onClick={() => { choose(null); inputRef.current?.focus(); }}>
            ×
          </button>
        )}
        {/* Submits the chosen value. The required check lives on the visible input (see the effect above). */}
        <input type="hidden" name={name} value={selectedValue ?? ''} readOnly />
        {selected?.description && !editing && <small className={styles.selectedDescription}>{selected.description}</small>}
        {open && (
          <ul id={listId} role="listbox" className={styles.list} aria-label={label}>
            {filtered.length === 0 && <li className={styles.empty} role="presentation">{loading ? 'Loading…' : emptyText}</li>}
            {filtered.map((option, index) => {
              // Show a heading where the group changes from the previous option.
              const heading = option.group && option.group !== filtered[index - 1]?.group ? option.group : null;
              return [
                heading && <li key={`group-${heading}`} role="presentation" className={styles.group}>{heading}</li>,
                <li
                  key={option.value}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-selected={option.value === selectedValue}
                  className={`${styles.option} ${option === active ? styles.active : ''}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(option)}
                >
                  <span>{option.label}</span>
                  {option.description && <small>{option.description}</small>}
                </li>,
              ];
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
