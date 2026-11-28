import { Bell, List, Map as MapIcon } from 'lucide-react';
import { SelectedLocationChip } from './SelectedLocationChip';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export type ViewMode = 'list' | 'map';
export type SortOption = 'relevance' | 'price_asc' | 'price_desc' | 'date_desc' | 'date_asc';

interface ResultsHeaderProps {
  title?: string;
  scopeLabels?: string[];
  /** The location the search is scoped to, shown as a removable chip. */
  selectedLocation?: {
    label: string;
    contextLabel?: string;
    onRemove?: () => void;
    onChange?: () => void;
  };
  /** Every result on offer (listings plus new-development homes). */
  resultCount?: number;
  /** How many of resultCount are new-development homes; shown as a separate line, never as listings. */
  newDevelopmentHomeCount?: number;
  isLoading?: boolean;
  hasError?: boolean;
  viewMode: ViewMode;
  sortBy: SortOption;
  onViewModeChange: (mode: ViewMode) => void;
  onSortChange: (sort: SortOption) => void;
  onSaveSearch?: () => void;
  hideDesktopActions?: boolean;
  /** Opt-in (Commercial): the whole status line in every state. Residential omits it. */
  countLabel?: string;
  /** Opt-in: hide the List/Map toggle when the results carry no map coordinates. */
  showViewToggle?: boolean;
  /** Opt-in: offer only these sorts; default is every sort. */
  sortOptions?: readonly SortOption[];
}

const SORT_OPTION_LABELS: Record<SortOption, string> = {
  relevance: 'Recommended',
  price_asc: 'Lowest price',
  price_desc: 'Highest price',
  date_desc: 'Newest listed',
  date_asc: 'Oldest listed',
};
const ALL_SORT_OPTIONS: readonly SortOption[] = [
  'relevance',
  'price_asc',
  'price_desc',
  'date_desc',
  'date_asc',
];
function formatResultCountLabel(total: number, newDevelopmentHomes: number): string {
  const homes = Math.min(Math.max(0, Math.floor(newDevelopmentHomes)), total);
  const listings = total - homes;
  const listingLabel = `${listings.toLocaleString()} ${listings === 1 ? 'listing' : 'listings'}`;
  return homes > 0
    ? `${listingLabel} · ${homes.toLocaleString()} new-development ${homes === 1 ? 'home' : 'homes'}`
    : listingLabel;
}

export function ResultsHeader({
  title = 'Properties',
  scopeLabels = [],
  selectedLocation,
  resultCount,
  newDevelopmentHomeCount = 0,
  isLoading,
  hasError,
  viewMode,
  sortBy,
  onViewModeChange,
  onSortChange,
  onSaveSearch,
  hideDesktopActions = false,
  countLabel: countLabelOverride,
  showViewToggle = true,
  sortOptions,
}: ResultsHeaderProps) {
  const hasSettledCount = !isLoading && !hasError && typeof resultCount === 'number';
  const countLabel =
    countLabelOverride ??
    (isLoading
      ? 'Finding properties that match your search'
      : hasError
        ? 'Property results are temporarily unavailable'
        : hasSettledCount
          ? formatResultCountLabel(resultCount, newDevelopmentHomeCount)
          : 'Preparing property results');

  return (
    <header className="border-b border-slate-200 pb-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">{title}</h1>
          <p role="status" className="mt-1.5 text-sm text-slate-500">
            {countLabel}
          </p>
          {scopeLabels.length > 0 || selectedLocation ? (
            <div className="mt-3 flex flex-wrap gap-2" aria-label="Search scope">
              {selectedLocation ? (
                <SelectedLocationChip
                  label={selectedLocation.label}
                  contextLabel={selectedLocation.contextLabel}
                  onRemove={selectedLocation.onRemove}
                  onChange={selectedLocation.onChange}
                />
              ) : null}
              {scopeLabels.map(label => (
                <span
                  key={label}
                  className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  {label}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        {!isLoading && !hasError ? (
          <ResultsHeaderActions
            viewMode={viewMode}
            sortBy={sortBy}
            onViewModeChange={onViewModeChange}
            onSortChange={onSortChange}
            onSaveSearch={onSaveSearch}
            showViewToggle={showViewToggle}
            sortOptions={sortOptions}
            className={hideDesktopActions ? 'lg:hidden' : undefined}
          />
        ) : null}
      </div>
    </header>
  );
}

export function ResultsHeaderActions({
  viewMode,
  sortBy,
  onViewModeChange,
  onSortChange,
  onSaveSearch,
  showViewToggle = true,
  sortOptions = ALL_SORT_OPTIONS,
  className = '',
}: Pick<
  ResultsHeaderProps,
  | 'viewMode'
  | 'sortBy'
  | 'onViewModeChange'
  | 'onSortChange'
  | 'onSaveSearch'
  | 'showViewToggle'
  | 'sortOptions'
> & {
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-center gap-2 sm:flex-nowrap ${className}`}>
      {onSaveSearch ? (
        <Button
          type="button"
          variant="outline"
          className="hidden h-10 rounded-lg border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:inline-flex"
          onClick={onSaveSearch}
        >
          <Bell className="mr-2 h-4 w-4" aria-hidden="true" />
          Save search
        </Button>
      ) : null}

      {showViewToggle ? (
        <div className="hidden h-10 items-center rounded-lg border border-slate-200 bg-white p-1 sm:flex">
          <ViewButton
            label="List"
            icon={List}
            selected={viewMode === 'list'}
            onClick={() => onViewModeChange('list')}
          />
          <ViewButton
            label="Map"
            icon={MapIcon}
            selected={viewMode === 'map'}
            onClick={() => onViewModeChange('map')}
          />
        </div>
      ) : null}

      <Select value={sortBy} onValueChange={value => onSortChange(value as SortOption)}>
        <SelectTrigger
          aria-label="Sort properties"
          className="h-10 min-w-[190px] flex-1 rounded-lg border-slate-200 bg-white font-semibold text-slate-700 shadow-none sm:flex-none"
        >
          <span className="mr-1 shrink-0 text-slate-500">Sort by</span>
          <SelectValue placeholder="Recommended" />
        </SelectTrigger>
        <SelectContent>
          {sortOptions.map(option => (
            <SelectItem key={option} value={option}>
              {SORT_OPTION_LABELS[option]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function ViewButton({
  label,
  icon: Icon,
  selected,
  onClick,
}: {
  label: 'List' | 'Map';
  icon: typeof List;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Show ${label.toLowerCase()} view`}
      aria-pressed={selected}
      onClick={onClick}
      className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors ${
        selected ? 'bg-slate-100 text-slate-950' : 'text-slate-500 hover:text-slate-800'
      }`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {label}
    </button>
  );
}
