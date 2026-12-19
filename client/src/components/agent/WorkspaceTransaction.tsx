import { useLocation, useSearch } from 'wouter';
import type { TransactionFilter } from './today/workspace';

const options = [
  ['all', 'All work'],
  ['sale', 'Sales'],
  ['rent', 'Rentals'],
  ['unknown', 'Unknown type'],
] as const;

const workspacePaths = new Set([
  '/agent/dashboard',
  '/agent/listings',
  '/agent/leads',
  '/agent/productivity',
]);

export function workspaceTransaction(search: string): TransactionFilter {
  const value = new URLSearchParams(search).get('transaction');
  return options.find(([filter]) => filter === value)?.[0] ?? 'all';
}

export function workspaceHref(href: string, filter: TransactionFilter) {
  const [path, search] = href.split('?');
  if (!workspacePaths.has(path)) return href;
  const params = new URLSearchParams(search);
  if (filter === 'all') params.delete('transaction');
  else params.set('transaction', filter);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function WorkspaceTransaction() {
  const [path, navigate] = useLocation();
  const search = useSearch();
  const selected = workspaceTransaction(search);
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter workspace by transaction type">
      {options.map(([filter, label]) => (
        <button
          key={filter}
          type="button"
          aria-pressed={selected === filter}
          onClick={() => navigate(workspaceHref(`${path}?${search}`, filter))}
          className="min-h-10 rounded-full border px-3 text-sm font-medium aria-pressed:border-primary aria-pressed:bg-blue-50 aria-pressed:text-primary"
        >
          {label}
        </button>
      ))}
    </div>
  );
}
