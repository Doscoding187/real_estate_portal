import { useState } from 'react';
import { Link } from 'wouter';
import { Check, Circle, CircleDot, X } from 'lucide-react';
import { toast } from 'sonner';
import { trpc } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import { AdvertCreativeEditor } from './AdvertCreativeEditor';
import { PaymentPanel, type BankDetails, type PayableAdvert } from './PaymentPanel';
import {
  CLICK_REPORT_LABEL,
  HOLD_RULE_TEXT,
  advertNextAction,
  buildAdvertTimeline,
  formatDayLong,
  formatRand,
  type AdvertForTimeline,
  type AdvertisingOwnerKind,
  type TimelineStep,
} from './advertisingUtils';

export function AdvertTimeline({ advert, now }: { advert: AdvertForTimeline; now?: Date }) {
  const steps: TimelineStep[] = buildAdvertTimeline(advert, now);
  return (
    <ol className="space-y-3" data-testid="advert-timeline" aria-label="Advert progress">
      {steps.map(step => (
        <li
          key={step.key}
          data-step={step.key}
          data-state={step.state}
          className="flex items-start gap-3 text-sm"
        >
          <span
            className={
              step.state === 'done'
                ? 'mt-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white'
                : step.state === 'failed'
                  ? 'mt-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white'
                  : step.state === 'current'
                    ? 'mt-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[var(--primary)] text-[var(--primary)]'
                    : 'mt-0.5 flex h-5 w-5 items-center justify-center rounded-full border text-muted-foreground'
            }
          >
            {step.state === 'done' ? (
              <Check className="h-3 w-3" />
            ) : step.state === 'failed' ? (
              <X className="h-3 w-3" />
            ) : step.state === 'current' ? (
              <CircleDot className="h-3 w-3" />
            ) : (
              <Circle className="h-3 w-3" />
            )}
          </span>
          <span className={step.state === 'pending' ? 'text-muted-foreground' : 'font-medium'}>
            {step.label}
            {step.note ? (
              <span className="ml-2 text-xs font-normal text-muted-foreground">{step.note}</span>
            ) : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Cancel is offered only before payment: no proof awaiting review and the invoice not paid. */
export function canCancelBooking(advert: {
  status: string;
  proofPending?: boolean;
  invoice: { status: string } | null;
}): boolean {
  if (advert.status !== 'quoted' && advert.status !== 'invoiced') return false;
  if (advert.proofPending) return false;
  return (
    !advert.invoice || advert.invoice.status === 'issued' || advert.invoice.status === 'overdue'
  );
}

export function AdvertDetail({
  id,
  base,
  ownerContext,
}: {
  id: number;
  base: string;
  ownerContext?: { kind: AdvertisingOwnerKind; ownerId: number };
}) {
  const utils = trpc.useUtils();
  const query = trpc.locationBillboard.workspace.getAdvert.useQuery({ id }, { retry: false });
  const [confirmCancel, setConfirmCancel] = useState(false);
  const cancel = trpc.locationBillboard.workspace.cancelBooking.useMutation({
    onSuccess: async () => {
      await utils.locationBillboard.workspace.invalidate();
      toast.success('Booking cancelled. The area is free again.');
      setConfirmCancel(false);
    },
    onError: error => toast.error(error.message),
  });

  if (query.isLoading) return <p className="text-sm text-muted-foreground">Loading</p>;
  if (query.isError || !query.data) {
    return (
      <p className="text-sm text-muted-foreground">
        This advert could not be loaded.{' '}
        <Link className="underline" href={base}>
          Back to Advertising
        </Link>
      </p>
    );
  }

  const { advert, report, bankDetails } = query.data;
  const placeName = advert.placeName ?? 'this area';
  const open = advert.status !== 'cancelled' && advert.effectiveStatus !== 'ended';
  const unpaid = advert.invoice && advert.invoice.status !== 'paid';
  const payable: PayableAdvert = {
    id: advert.id,
    invoice: advert.invoice,
    proofPending: advert.proofPending,
  };

  return (
    <div className="space-y-6" data-testid="advert-detail">
      <div>
        <Link className="text-sm text-muted-foreground underline" href={base}>
          Advertising
        </Link>
        <h2 className="mt-1 text-xl font-semibold">Location billboard: {placeName}</h2>
        <p className="text-sm text-muted-foreground">
          {formatDayLong(advert.startsAt)} to {formatDayLong(advert.endsAt)} ·{' '}
          {advertNextAction(advert)}
        </p>
      </div>

      <section className="rounded-xl border bg-card p-4 md:p-5">
        <h3 className="mb-3 text-base font-semibold">Progress</h3>
        <AdvertTimeline advert={advert} />
      </section>

      {advert.invoice ? (
        <section
          className="space-y-3 rounded-xl border bg-card p-4 md:p-5"
          data-testid="invoice-block"
        >
          <h3 className="text-base font-semibold">Invoice</h3>
          <p className="text-sm">
            <span className="font-mono">{advert.invoice.invoiceNumber}</span> ·{' '}
            {advert.invoice.currency === 'ZAR'
              ? formatRand(advert.invoice.amountDue)
              : `${advert.invoice.currency} ${(advert.invoice.amountDue / 100).toFixed(2)}`}{' '}
            · {advert.invoice.status.replace(/_/g, ' ')}
          </p>
          {unpaid && open && !advert.proofPending && advert.holdExpiresAt ? (
            <p className="text-xs text-muted-foreground">
              {HOLD_RULE_TEXT} Held until {formatDayLong(advert.holdExpiresAt)}.
            </p>
          ) : null}
          {open && unpaid ? (
            <PaymentPanel campaign={payable} bank={bankDetails as BankDetails} />
          ) : null}
        </section>
      ) : null}

      {canCancelBooking(advert) ? (
        <section className="rounded-xl border bg-card p-4 md:p-5">
          {confirmCancel ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm">Cancel this booking and release the area?</p>
              <Button
                variant="destructive"
                size="sm"
                disabled={cancel.isPending}
                onClick={() => cancel.mutate({ campaignId: advert.id })}
              >
                Yes, cancel booking
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmCancel(false)}>
                Keep booking
              </Button>
            </div>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setConfirmCancel(true)}>
              Cancel booking
            </Button>
          )}
        </section>
      ) : null}

      {open ? (
        <AdvertCreativeEditor advert={advert} placeName={placeName} ownerContext={ownerContext} />
      ) : null}

      <section
        className="space-y-2 rounded-xl border bg-card p-4 md:p-5"
        data-testid="click-report"
      >
        <h3 className="text-base font-semibold">Clicks</h3>
        <p className="text-sm">
          Total clicks: <span className="font-semibold">{report.totalClicks}</span>
        </p>
        {report.byDay.length ? (
          <ul className="text-xs text-muted-foreground">
            {report.byDay.map(row => (
              <li key={row.day}>
                {row.day}: {row.clicks}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">No clicks yet.</p>
        )}
        <p className="text-xs text-muted-foreground">{CLICK_REPORT_LABEL}</p>
      </section>
    </div>
  );
}
