import { useState } from 'react';
import { Link } from 'wouter';
import { toast } from 'sonner';
import { trpc, type RouterOutputs } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AvailabilityCalendar } from './AvailabilityCalendar';
import { PaymentPanel } from './PaymentPanel';
import {
  HOLD_RULE_TEXT,
  endDayKeyFor,
  formatDayLong,
  formatRand,
  startsAtIsoFor,
  type AdvertisingOwnerKind,
} from './advertisingUtils';

type BookResult = RouterOutputs['locationBillboard']['workspace']['book'];

const STEPS = ['Choose an area', 'Choose dates', 'Confirm'] as const;

function StepHeader({ step }: { step: 1 | 2 | 3 }) {
  return (
    <ol className="flex flex-wrap gap-2 text-sm" aria-label="Booking steps">
      {STEPS.map((label, index) => {
        const n = index + 1;
        const state = n === step ? 'current' : n < step ? 'done' : 'todo';
        return (
          <li
            key={label}
            aria-current={state === 'current' ? 'step' : undefined}
            className={
              state === 'current'
                ? 'rounded-full bg-[var(--primary)] px-3 py-1 font-medium text-white'
                : state === 'done'
                  ? 'rounded-full bg-muted px-3 py-1 font-medium'
                  : 'rounded-full px-3 py-1 text-muted-foreground'
            }
          >
            {n}. {label}
          </li>
        );
      })}
    </ol>
  );
}

/** Three-step booking: area, dates, confirm. Shows the invoice and proof upload on success. */
export function BookingFlow({
  base,
  ownerContext,
}: {
  base: string;
  ownerContext: { kind: AdvertisingOwnerKind; ownerId: number };
}) {
  const utils = trpc.useUtils();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [place, setPlace] = useState<{ canonicalPlaceId: string; label: string } | null>(null);
  const [search, setSearch] = useState('');
  const [proofSent, setProofSent] = useState(false);
  const bookable = trpc.locationBillboard.workspace.bookablePlaces.useQuery(
    { query: search.trim() || undefined },
    { retry: false },
  );
  const [startDay, setStartDay] = useState<string | null>(null);
  const [result, setResult] = useState<BookResult | null>(null);

  const availability = trpc.locationBillboard.workspace.availability.useQuery(
    { canonicalPlaceId: place?.canonicalPlaceId ?? '' },
    { enabled: Boolean(place), retry: false },
  );
  const book = trpc.locationBillboard.workspace.book.useMutation({
    onSuccess: async data => {
      setResult(data);
      await utils.locationBillboard.workspace.invalidate();
    },
    onError: error => toast.error(error.message),
  });

  if (result) {
    const { campaign, bankDetails } = result;
    return (
      <div className="space-y-5" data-testid="book-success">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="font-semibold text-emerald-900">Billboard booked. Now pay to confirm it.</p>
          {campaign.invoice ? (
            <p className="mt-1 text-sm text-emerald-900">
              Invoice <span className="font-mono">{campaign.invoice.invoiceNumber}</span> for{' '}
              <span className="font-semibold">
                {campaign.invoice.currency === 'ZAR'
                  ? formatRand(campaign.invoice.amountDue)
                  : `${campaign.invoice.currency} ${(campaign.invoice.amountDue / 100).toFixed(2)}`}
              </span>
              . Payment reference{' '}
              <span className="font-mono">{campaign.invoice.paymentReference}</span>.
            </p>
          ) : null}
          <p className="mt-1 text-sm text-emerald-900">{HOLD_RULE_TEXT}</p>
        </div>
        <PaymentPanel
          campaign={{ ...campaign, proofPending: campaign.proofPending || proofSent }}
          bank={bankDetails}
          onSubmitted={() => setProofSent(true)}
        />
        <Button asChild>
          <Link href={`${base}/${campaign.id}`}>Next: add your advert</Link>
        </Button>
      </div>
    );
  }

  const data = availability.data;
  const unavailable = Boolean(place) && availability.isError;

  return (
    <div className="space-y-5">
      <StepHeader step={step} />

      {step === 1 ? (
        <div className="space-y-4">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Which area do you want to advertise in?</span>
            <Input
              value={search}
              maxLength={100}
              placeholder="Search areas open for booking"
              onChange={event => {
                setSearch(event.target.value);
                setPlace(null);
                setStartDay(null);
              }}
            />
          </label>
          {bookable.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading areas…</p>
          ) : bookable.data?.length ? (
            <ul className="grid gap-2 sm:grid-cols-2" data-testid="bookable-places">
              {bookable.data.map(option => (
                <li key={option.canonicalPlaceId}>
                  <button
                    type="button"
                    aria-pressed={place?.canonicalPlaceId === option.canonicalPlaceId}
                    className={`w-full rounded-lg border p-3 text-left text-sm hover:bg-accent ${
                      place?.canonicalPlaceId === option.canonicalPlaceId
                        ? 'border-[var(--primary)] bg-accent'
                        : ''
                    }`}
                    onClick={() => {
                      setPlace({
                        canonicalPlaceId: option.canonicalPlaceId,
                        label: option.placeName,
                      });
                      setStartDay(null);
                    }}
                  >
                    <span className="block font-medium">{option.placeName}</span>
                    <span className="block text-muted-foreground">
                      {formatRand(option.priceCents)} / 30 days
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-md border p-3 text-sm" data-testid="no-bookable-places">
              Not available for booking yet
            </p>
          )}
          {place && availability.isLoading ? (
            <p className="text-sm text-muted-foreground">Checking availability…</p>
          ) : null}
          {unavailable ? (
            <p className="rounded-md border p-3 text-sm" data-testid="not-available">
              Not available for booking yet
            </p>
          ) : null}
          {data ? (
            <p className="text-sm" data-testid="area-price">
              {data.placeName ?? place?.label}: {formatRand(data.priceCents)} for {data.termDays}{' '}
              days.
            </p>
          ) : null}
          <Button disabled={!data} onClick={() => setStep(2)}>
            Continue
          </Button>
        </div>
      ) : null}

      {step === 2 && data ? (
        <div className="space-y-4">
          <AvailabilityCalendar booked={data.booked} value={startDay} onChange={setStartDay} />
          <div className="rounded-xl border bg-card p-4 text-sm" data-testid="date-summary">
            {startDay ? (
              <p>
                <span className="font-medium">Starts</span> {formatDayLong(`${startDay} 00:00:00`)}
                {' · '}
                <span className="font-medium">Ends</span>{' '}
                {formatDayLong(`${endDayKeyFor(startDay)} 00:00:00`)}{' '}
                <span className="text-muted-foreground">({data.termDays} days)</span>
              </p>
            ) : (
              <p className="text-muted-foreground">
                Pick a start date. Booked days are greyed out.
              </p>
            )}
            <p className="mt-2 text-base font-semibold" data-testid="date-price">
              {formatRand(data.priceCents)}
            </p>
            <p className="text-muted-foreground">{HOLD_RULE_TEXT}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button disabled={!startDay} onClick={() => setStep(3)}>
              Continue
            </Button>
          </div>
        </div>
      ) : null}

      {step === 3 && data && startDay ? (
        <div className="space-y-4">
          <dl
            className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-xl border bg-card p-4 text-sm"
            data-testid="confirm-summary"
          >
            <dt className="text-muted-foreground">Area</dt>
            <dd className="font-medium">{data.placeName ?? place?.label}</dd>
            <dt className="text-muted-foreground">Starts</dt>
            <dd>{formatDayLong(`${startDay} 00:00:00`)}</dd>
            <dt className="text-muted-foreground">Ends</dt>
            <dd>{formatDayLong(`${endDayKeyFor(startDay)} 00:00:00`)}</dd>
            <dt className="text-muted-foreground">Price</dt>
            <dd className="font-semibold">{formatRand(data.priceCents)}</dd>
          </dl>
          <p className="text-sm text-muted-foreground">{HOLD_RULE_TEXT}</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStep(2)}>
              Back
            </Button>
            <Button
              disabled={book.isPending}
              onClick={() =>
                book.mutate({
                  ownerContext,
                  canonicalPlaceId: data.canonicalPlaceId,
                  // 00:00 Africa/Johannesburg of the chosen day (22:00 UTC the day before).
                  startsAt: startsAtIsoFor(startDay),
                })
              }
            >
              {book.isPending ? 'Booking' : 'Confirm booking'}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
