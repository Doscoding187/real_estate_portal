import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { trpc } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import { LocationBillboard } from '@/components/location/LocationBillboard';
import { AdvertDetail } from './AdvertDetail';
import { BookingFlow } from './BookingFlow';
import {
  OWNER_BASE_PATH,
  advertNextAction,
  formatDayLong,
  formatRand,
  type AdvertisingOwnerKind,
} from './advertisingUtils';

const PILL: Record<string, string> = {
  active: 'bg-emerald-100 text-emerald-900',
  scheduled: 'bg-sky-100 text-sky-900',
  ended: 'bg-slate-100 text-slate-700',
  cancelled: 'bg-rose-100 text-rose-900',
};

/** Why this account cannot advertise, with the next step. */
export function unavailableCopy(
  reason: 'agency_managed' | 'no_business_profile' | 'not_eligible' | null | undefined,
  agencyName?: string | null,
): string {
  if (reason === 'agency_managed') {
    return `Advertising for ${agencyName || 'your agency'} is booked by your agency's admin. Ask them to book a billboard for your area.`;
  }
  if (reason === 'not_eligible') {
    return 'Your account must be approved before you can advertise.';
  }
  return 'Finish your profile to start advertising.';
}

export function CatalogueCard({
  base,
  advertiserName,
  canBook,
  blockedReason,
}: {
  base: string;
  advertiserName: string;
  canBook: boolean;
  blockedReason?: string | null;
}) {
  const catalogue = trpc.locationBillboard.workspace.catalogue.useQuery(undefined, {
    retry: false,
  });
  const item = catalogue.data?.find(entry => entry.key === 'location_billboard');
  if (catalogue.isLoading) return <p className="text-sm text-muted-foreground">Loading</p>;
  if (!item) return null;

  return (
    <section
      className="overflow-hidden rounded-2xl border bg-card shadow-sm"
      data-testid="catalogue-location-billboard"
    >
      <div className="grid gap-0 md:grid-cols-[1.1fr_1fr]">
        <div className="space-y-3 p-5 md:p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Placement
          </p>
          <h2 className="text-xl font-semibold">{item.title}</h2>
          <p className="text-sm text-muted-foreground">
            Exclusive: one advertiser per area, for 30 days, shown on the area guide.
          </p>
          {item.enabled ? (
            <>
              {item.fromPriceCents ? (
                <p className="text-lg font-semibold" data-testid="catalogue-from-price">
                  From {formatRand(item.fromPriceCents)} / 30 days
                </p>
              ) : null}
              {canBook ? (
                <Button asChild>
                  <Link href={`${base}/book`}>Book a billboard</Link>
                </Button>
              ) : (
                <p className="text-sm text-amber-800">{blockedReason}</p>
              )}
            </>
          ) : (
            <p className="text-base font-semibold" data-testid="catalogue-coming-soon">
              No billboards are listed here yet — new placements appear as locations are verified.
            </p>
          )}
        </div>
        <div className="pointer-events-none border-t bg-muted/40 p-4 md:border-l md:border-t-0">
          <p className="mb-2 text-xs font-medium text-muted-foreground">Preview (sample content)</p>
          <LocationBillboard
            testId="catalogue-preview"
            preview
            placeName="Sample suburb"
            campaign={{
              id: 0,
              advertiserName,
              creativeType: 'structured',
              headline: 'Your name, first on the area guide',
              body: 'Be the one advertiser people see when they research this area.',
              ctaLabel: 'Find out more',
              altText: null,
              imageUrl: null,
              clickHref: '/api/billboard/click/0',
            }}
          />
        </div>
      </div>
    </section>
  );
}

function MyAdverts({
  base,
  ownerContext,
}: {
  base: string;
  ownerContext: { kind: AdvertisingOwnerKind; ownerId: number };
}) {
  const adverts = trpc.locationBillboard.workspace.myAdverts.useQuery(
    { ownerContext },
    { retry: false },
  );
  return (
    <section className="space-y-3" data-testid="my-adverts">
      <h2 className="text-lg font-semibold">My adverts</h2>
      {adverts.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading</p>
      ) : adverts.isError ? (
        <p className="text-sm text-muted-foreground">Your adverts could not be loaded.</p>
      ) : adverts.data?.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {adverts.data.map(advert => (
            <li key={advert.id} className="rounded-xl border bg-card p-4">
              <Link href={`${base}/${advert.id}`} className="block space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">{advert.placeName ?? 'Unnamed place'}</p>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${PILL[advert.effectiveStatus] ?? 'bg-amber-100 text-amber-900'}`}
                  >
                    {advert.status === 'cancelled'
                      ? 'cancelled'
                      : advert.effectiveStatus.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatDayLong(advert.startsAt)} to {formatDayLong(advert.endsAt)}
                </p>
                <p className="text-sm font-medium text-[var(--primary)]">
                  {advertNextAction(advert)}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          You have no adverts yet. Book a billboard to get started.
        </p>
      )}
    </section>
  );
}

/**
 * The shared Advertising page for the agent, agency and developer dashboards.
 * Routes (relative to `base`): "" home, "/book" booking flow, "/:id" advert detail.
 */
export function AdvertisingWorkspace({ kind }: { kind: AdvertisingOwnerKind }) {
  const base = OWNER_BASE_PATH[kind];
  const [location] = useLocation();
  const context = trpc.locationBillboard.workspace.context.useQuery(undefined, { retry: false });
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const mine = (context.data?.contexts ?? []).filter(c => c.kind === kind);
  const current = mine.find(c => c.ownerId === selectedId) ?? mine[0];
  const rest = location
    .split('?')[0]
    .replace(base, '')
    .replace(/^\/+|\/+$/g, '');

  if (context.isLoading) {
    return <p className="text-sm text-muted-foreground">Loading</p>;
  }
  if (!current) {
    return (
      <div className="space-y-2" data-testid="advertising-unavailable">
        <h1 className="text-2xl font-semibold">Advertising</h1>
        <p className="text-sm text-muted-foreground" data-testid="advertising-unavailable-reason">
          {unavailableCopy(context.data?.reason, context.data?.agencyName)}
        </p>
      </div>
    );
  }

  const ownerContext = { kind: current.kind, ownerId: current.ownerId };
  const blockedReason =
    current.advertiserStatus === 'pending_review'
      ? 'Your account is awaiting approval before you can book. We will review it shortly.'
      : current.advertiserStatus === 'suspended' || current.advertiserStatus === 'rejected'
        ? 'Advertising is not available for this account.'
        : !current.eligible
          ? unavailableCopy('not_eligible')
          : null;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6" data-testid="advertising-workspace">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Advertising</h1>
        <p className="text-sm text-muted-foreground">
          Book a placement, pay by EFT and manage your adverts for {current.label}.
        </p>
        {mine.length > 1 ? (
          <label className="flex max-w-xs flex-col gap-1 pt-2 text-sm">
            <span className="font-medium">Advertising as</span>
            <select
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={current.ownerId}
              onChange={event => setSelectedId(Number(event.target.value))}
            >
              {mine.map(entry => (
                <option key={entry.ownerId} value={entry.ownerId}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </header>

      {rest === 'book' ? (
        <div className="space-y-4">
          <Link className="text-sm text-muted-foreground underline" href={base}>
            Advertising
          </Link>
          <h2 className="text-xl font-semibold">Book a location billboard</h2>
          {blockedReason ? (
            <p className="text-sm text-amber-800">{blockedReason}</p>
          ) : (
            <BookingFlow base={base} ownerContext={ownerContext} />
          )}
        </div>
      ) : /^\d+$/.test(rest) ? (
        <AdvertDetail id={Number(rest)} base={base} ownerContext={ownerContext} />
      ) : (
        <div className="space-y-8">
          <CatalogueCard
            base={base}
            advertiserName={current.label}
            canBook={!blockedReason}
            blockedReason={blockedReason}
          />
          <MyAdverts base={base} ownerContext={ownerContext} />
        </div>
      )}
    </div>
  );
}
