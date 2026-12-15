import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { RefreshCw } from 'lucide-react';

export function WorkspaceHeader({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.04em] text-slate-950">
          {title}
        </h1>
        <p className="text-sm text-slate-600">{description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </header>
  );
}

export function WorkspaceRetry({ label, retry }: { label: string; retry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
    >
      Couldn’t load {label}.
      <Button variant="outline" onClick={retry}>
        <RefreshCw size={15} />
        Try again
      </Button>
    </div>
  );
}
