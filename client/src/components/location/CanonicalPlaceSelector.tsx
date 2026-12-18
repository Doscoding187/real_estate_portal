import { useEffect, useId, useState } from 'react';
import { trpc } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import {
  isCanonicalPlaceId,
  normalizePlaceQuery,
  type PlaceSearchScope,
} from '@shared/placeAuthority';

export interface CanonicalPlaceSelection {
  canonicalPlaceId: string;
  label: string;
  placeType: string;
  scope: PlaceSearchScope;
  administrativeContext: string | null;
  canonicalPath?: string | null;
  parentPlaceId?: string | null;
  provincePlaceId?: string | null;
  cityPlaceId?: string | null;
}

export interface CanonicalPlaceOption {
  placeId: string;
  preferredPublicLabel: string | null;
  placeType: string;
  searchEligible: boolean;
  searchScope: PlaceSearchScope | null;
  context: {
    administrativeContext: string | null;
    cityPlaceId?: string | null;
    provincePlaceId?: string | null;
  };
  matchedName: string;
  isAliasMatch: boolean;
  canonicalPath?: string | null;
}

export interface CanonicalPlaceDiscovery {
  query: string;
  outcome: 'resolved' | 'ambiguous' | 'no_result';
  results: CanonicalPlaceOption[];
}

const factualTypeLabel = (type: string) => type.replace(/_/g, ' ');
const displayTypeLabel = (type: string) => {
  const label = factualTypeLabel(type);
  return label.charAt(0).toUpperCase() + label.slice(1);
};

export interface CanonicalPlaceDisplayOption {
  option: CanonicalPlaceOption;
  displayLabel: string;
}

function canonicalPlaceBaseLabel(option: CanonicalPlaceOption): string {
  return [
    option.preferredPublicLabel,
    factualTypeLabel(option.placeType),
    option.context.administrativeContext,
    option.isAliasMatch ? `Also known as ${option.matchedName}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Keep only unique displayed labels. An unresolved collision group is hidden
 * as a whole; Place IDs remain internal identity and are never labels.
 */
export function buildCanonicalPlaceDisplayOptions(
  options: CanonicalPlaceOption[],
): CanonicalPlaceDisplayOption[] {
  const groups = new Map<string, CanonicalPlaceOption[]>();
  for (const option of options) {
    const label = canonicalPlaceBaseLabel(option);
    groups.set(label, [...(groups.get(label) ?? []), option]);
  }

  return [...groups.entries()]
    .filter(([, group]) => group.length === 1)
    .map(([displayLabel, [option]]) => ({ option, displayLabel }));
}

/**
 * Display and explicit selection only. A name match never assigns identity.
 * Editing the selected text clears identity immediately, before any request.
 * Responses for an earlier query cannot provide selectable options.
 */
export function CanonicalPlaceSelectorView({
  value,
  onChange,
  query,
  onQueryChange,
  discovery,
  pending,
  error,
  label = 'Location',
  purpose = 'authoring',
  inputId: suppliedInputId,
  placeholder,
  hint,
  compact = false,
  labelClassName,
  inputClassName,
  statusClassName,
  optionFilter,
  clearable = false,
}: {
  value: CanonicalPlaceSelection | null;
  onChange: (value: CanonicalPlaceSelection | null) => void;
  query: string;
  onQueryChange: (query: string) => void;
  discovery: CanonicalPlaceDiscovery | undefined;
  pending: boolean;
  error: boolean;
  label?: string;
  purpose?: 'authoring' | 'search';
  inputId?: string;
  placeholder?: string;
  hint?: string;
  compact?: boolean;
  labelClassName?: string;
  inputClassName?: string;
  statusClassName?: string;
  /** Extra restriction on the options offered (for example suburbs only). */
  optionFilter?: (option: CanonicalPlaceOption) => boolean;
  /** Show a "Change" button on a selected place that clears it. */
  clearable?: boolean;
}) {
  const generatedId = useId();
  const inputId = suppliedInputId ?? generatedId;
  const resultsId = useId();
  const statusId = useId();
  const hintId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const normalized = normalizePlaceQuery(query);
  const current = Boolean(normalized && discovery?.query === normalized && !pending && !error);
  const eligibleOptions = current
    ? discovery!.results.filter(
        candidate =>
          candidate.searchEligible &&
          isCanonicalPlaceId(candidate.placeId) &&
          Boolean(candidate.preferredPublicLabel?.trim()) &&
          candidate.searchScope !== null &&
          (!optionFilter || optionFilter(candidate)),
      )
    : [];
  const options = buildCanonicalPlaceDisplayOptions(eligibleOptions);
  const unresolvedCollisionCount = eligibleOptions.length - options.length;
  const choose = (index: number) => {
    const displayOption = options[index];
    if (!displayOption || !current) return;
    const { option } = displayOption;
    const selection: CanonicalPlaceSelection = {
      canonicalPlaceId: option.placeId,
      label: option.preferredPublicLabel!,
      placeType: option.placeType,
      scope: option.searchScope!,
      administrativeContext: option.context.administrativeContext,
      canonicalPath: option.canonicalPath,
      parentPlaceId: option.context.cityPlaceId || option.context.provincePlaceId || null,
    };
    if (option.context.provincePlaceId) selection.provincePlaceId = option.context.provincePlaceId;
    if (option.context.cityPlaceId) selection.cityPlaceId = option.context.cityPlaceId;
    onChange(selection);
    onQueryChange(selection.label);
    setOpen(false);
    setActive(-1);
  };
  const status = value
    ? `${value.label} selected.`
    : error
      ? purpose === 'search'
        ? 'Location search is unavailable. Try again.'
        : 'Location search is unavailable. Try again; your address details are preserved.'
      : pending && normalized
        ? 'Searching locations…'
        : current && unresolvedCollisionCount > 0
          ? 'Some matching places have the same label and are hidden. Choose a nearby larger place.'
          : current && !options.length
            ? purpose === 'search'
              ? 'No approved location found. Try another name.'
              : 'No approved location found. Try another name. You can save an unfinished draft.'
            : current && discovery?.outcome === 'ambiguous'
              ? 'Several locations match. Select the one you mean.'
              : options.length
                ? 'Select a location from the results.'
                : 'Type a city, town, suburb or locality.';

  return (
    <div className={compact ? 'space-y-1' : 'space-y-2'}>
      <label
        htmlFor={inputId}
        className={cn(
          compact ? 'text-[11px] font-medium text-slate-600' : 'text-sm font-medium',
          labelClassName,
        )}
      >
        {label}
      </label>
      <input
        id={inputId}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && options.length > 0}
        aria-controls={resultsId}
        aria-describedby={hint ? `${hintId} ${statusId}` : statusId}
        aria-activedescendant={
          open && active >= 0 && active < options.length ? `${resultsId}-${active}` : undefined
        }
        value={query}
        maxLength={200}
        autoComplete="off"
        placeholder={placeholder}
        className={cn(
          'flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm',
          compact ? 'h-9 pr-8' : 'h-10',
          inputClassName,
        )}
        onChange={event => {
          onChange(null);
          onQueryChange(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            setOpen(false);
            setActive(-1);
            return;
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            setActive(previous =>
              options.length
                ? previous < 0
                  ? direction === 1
                    ? 0
                    : options.length - 1
                  : (previous + direction + options.length) % options.length
                : -1,
            );
          } else if (event.key === 'Enter' && open) {
            event.preventDefault();
            if (active >= 0) choose(active);
          }
        }}
      />
      {hint && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      <p
        id={statusId}
        role="status"
        className={cn(
          compact
            ? value
              ? 'sr-only'
              : 'text-xs leading-4 text-muted-foreground'
            : 'text-sm text-muted-foreground',
          statusClassName,
        )}
      >
        {status}
      </p>
      {value && clearable && (
        <button
          type="button"
          className="text-xs font-medium text-blue-700 underline"
          onClick={() => {
            onChange(null);
            onQueryChange('');
            setOpen(false);
          }}
        >
          Change
        </button>
      )}
      {value && (
        <p className={compact ? 'sr-only' : 'text-sm'}>
          {displayTypeLabel(value.placeType)}
          {value.administrativeContext ? ` · ${value.administrativeContext}` : ''}
        </p>
      )}
      {open && options.length > 0 && (
        <ul
          id={resultsId}
          role="listbox"
          aria-label="Matching locations"
          className="rounded-md border bg-background"
        >
          {options.map(({ option, displayLabel }, index) => (
            <li key={option.placeId} role="presentation">
              <button
                type="button"
                role="option"
                aria-label={displayLabel}
                id={`${resultsId}-${index}`}
                tabIndex={-1}
                aria-selected={active === index}
                onClick={() => choose(index)}
                onMouseDown={event => event.preventDefault()}
                className={`w-full px-3 py-2 text-left text-sm hover:bg-accent ${active === index ? 'bg-accent' : ''}`}
              >
                <span className="block font-medium">{option.preferredPublicLabel}</span>
                <span className="block text-muted-foreground">
                  {displayTypeLabel(option.placeType)}
                  {option.context.administrativeContext
                    ? ` · ${option.context.administrativeContext}`
                    : ''}
                </span>
                {option.isAliasMatch && (
                  <span className="block text-muted-foreground">
                    Also known as {option.matchedName}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Approved Place selection for authoring; provider results cannot select identity. */
export function CanonicalPlaceSelector({
  value,
  onChange,
  label,
  purpose,
  inputId,
  placeholder,
  hint,
  compact,
  initialQuery,
  labelClassName,
  inputClassName,
  statusClassName,
  optionFilter,
  clearable,
  onQueryChange,
}: {
  value: CanonicalPlaceSelection | null;
  onChange: (value: CanonicalPlaceSelection | null) => void;
  label?: string;
  purpose?: 'authoring' | 'search';
  inputId?: string;
  placeholder?: string;
  hint?: string;
  compact?: boolean;
  initialQuery?: string;
  labelClassName?: string;
  inputClassName?: string;
  statusClassName?: string;
  optionFilter?: (option: CanonicalPlaceOption) => boolean;
  clearable?: boolean;
  /** Notified whenever the visible search text changes (typing, selecting or clearing). */
  onQueryChange?: (query: string) => void;
}) {
  const [query, setQuery] = useState(value?.label ?? initialQuery ?? '');
  const handleQueryChange = (next: string) => {
    setQuery(next);
    onQueryChange?.(next);
  };
  const [debounced, setDebounced] = useState(query);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), 250);
    return () => clearTimeout(timer);
  }, [query]);
  // Keyed on the selection's identity and label, not the object: a parent that
  // rebuilds `value` every render must not reset what the user is typing.
  const selectedId = value?.canonicalPlaceId;
  const selectedLabel = value?.label;
  useEffect(() => {
    if (selectedId && selectedLabel !== undefined) setQuery(selectedLabel);
  }, [selectedId, selectedLabel]);
  useEffect(() => {
    if (!value) setQuery(initialQuery ?? '');
  }, [initialQuery]);
  const lookup = trpc.placeAuthority.discover.useQuery(
    { query: debounced.trim() },
    {
      enabled: Boolean(debounced.trim()) && !value,
      retry: false,
    },
  );
  return (
    <CanonicalPlaceSelectorView
      value={value}
      onChange={onChange}
      label={label}
      purpose={purpose}
      inputId={inputId}
      placeholder={placeholder}
      hint={hint}
      compact={compact}
      labelClassName={labelClassName}
      inputClassName={inputClassName}
      statusClassName={statusClassName}
      optionFilter={optionFilter}
      clearable={clearable}
      query={query}
      onQueryChange={handleQueryChange}
      discovery={lookup.data}
      pending={normalizePlaceQuery(query) !== normalizePlaceQuery(debounced) || lookup.isFetching}
      error={lookup.isError && normalizePlaceQuery(query) === normalizePlaceQuery(debounced)}
    />
  );
}
