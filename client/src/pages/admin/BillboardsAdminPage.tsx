import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { trpc, type RouterOutputs } from '@/lib/trpc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { LocationBillboard } from '@/components/location/LocationBillboard';
import { fileToBase64 } from '@/lib/fileBase64';
import { PLACE_ID_REGEX } from '@shared/placeAuthority';
import { formatRand } from '@/features/advertising/advertisingUtils';
import {
  allowedBillboardActions,
  billboardChecklist,
  billboardScheduleBlockReason,
} from './billboardCampaignActions';

type Campaign = RouterOutputs['locationBillboard']['admin']['listCampaigns'][number];
type Advertiser = RouterOutputs['locationBillboard']['admin']['listAdvertisers'][number];

const REPORT_LABEL =
  'Server-counted clicks, deduplicated per visitor per day. Not unique people. Impressions not measured.';

function useDone() {
  const utils = trpc.useUtils();
  return {
    onSuccess: async () => {
      await utils.locationBillboard.admin.invalidate();
      toast.success('Saved');
    },
    onError: (error: { message: string }) => toast.error(error.message),
  };
}

function PlaceName({ placeId }: { placeId: string }) {
  const query = trpc.placeAuthority.resolveSearchPlace.useQuery(
    { placeId },
    { enabled: PLACE_ID_REGEX.test(placeId), retry: false, staleTime: 300_000 },
  );
  return (
    <span>
      {query.data?.label ?? (query.isLoading ? 'Looking up place' : 'Unknown place')}{' '}
      <span className="text-xs text-muted-foreground">({placeId})</span>
    </span>
  );
}

function statusTone(status: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (['approved', 'active', 'enabled', 'paid'].includes(status)) return 'default';
  if (['suspended', 'rejected', 'cancelled'].includes(status)) return 'destructive';
  if (['ended', 'disabled', 'draft', 'none'].includes(status)) return 'outline';
  return 'secondary';
}

function StatusBadge({ status }: { status: string }) {
  return <Badge variant={statusTone(status)}>{status.replace(/_/g, ' ')}</Badge>;
}

/** A button that first asks for a reason, for actions the server requires one for. */
function ReasonButton({
  label,
  disabled,
  onSubmit,
  testId,
}: {
  label: string;
  disabled?: boolean;
  onSubmit: (reason: string) => void;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) {
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => setOpen(true)}
        data-testid={testId}
      >
        {label}
      </Button>
    );
  }
  return (
    <span className="inline-flex items-center gap-2">
      <Input
        value={reason}
        onChange={event => setReason(event.target.value)}
        placeholder="Reason (required)"
        maxLength={1000}
        className="h-8 w-56"
        aria-label={`${label} reason`}
      />
      <Button
        size="sm"
        variant="destructive"
        disabled={disabled || !reason.trim()}
        onClick={() => {
          onSubmit(reason.trim());
          setOpen(false);
          setReason('');
        }}
      >
        Confirm {label.toLowerCase()}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
        Back
      </Button>
    </span>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
    </label>
  );
}

const selectClass = 'h-9 rounded-md border bg-background px-2 text-sm';
/** Same visible border and background as the selects beside the inputs. */
const inputClass = 'border-border bg-background';

// ---------------------------------------------------------------------------
// Advertisers
// ---------------------------------------------------------------------------

function AdvertisersTab({ advertisers }: { advertisers: Advertiser[] }) {
  const done = useDone();
  const [ownerKind, setOwnerKind] = useState<'agency' | 'agent' | 'developer'>('agency');
  const [ownerId, setOwnerId] = useState('');
  const create = trpc.locationBillboard.admin.createAdvertiser.useMutation({
    ...done,
    onSuccess: async () => {
      setOwnerId('');
      await done.onSuccess();
    },
  });
  const [ownerQuery, setOwnerQuery] = useState('');
  const owners = trpc.locationBillboard.admin.searchOwners.useQuery(
    { kind: ownerKind, query: ownerQuery.trim() },
    { enabled: ownerQuery.trim().length >= 2 && !ownerId },
  );
  const ownerIdNumber = Number(ownerId);
  const approve = trpc.locationBillboard.admin.approveAdvertiser.useMutation(done);
  const suspend = trpc.locationBillboard.admin.suspendAdvertiser.useMutation(done);
  const reject = trpc.locationBillboard.admin.rejectAdvertiser.useMutation(done);

  return (
    <div className="space-y-6">
      <form
        className="grid gap-3 rounded-lg border p-4 md:grid-cols-4"
        onSubmit={event => {
          event.preventDefault();
          create.mutate({ ownerKind, ownerId: ownerIdNumber });
        }}
      >
        <Field label="Owner type">
          <select
            className={selectClass}
            value={ownerKind}
            onChange={e => {
              setOwnerKind(e.target.value as 'agency' | 'agent' | 'developer');
              setOwnerId('');
              setOwnerQuery('');
            }}
          >
            <option value="agency">Agency</option>
            <option value="agent">Agent</option>
            <option value="developer">Developer organisation</option>
          </select>
        </Field>
        <div className="md:col-span-2">
          <Field label="Find the owner by name">
            <Input
              value={ownerQuery}
              placeholder="Type at least 2 letters"
              onChange={e => {
                setOwnerQuery(e.target.value);
                setOwnerId('');
              }}
              className={inputClass}
            />
          </Field>
          {ownerId ? (
            <p className="mt-1 text-sm" data-testid="owner-selected">
              Selected: {ownerQuery} (#{ownerId})
            </p>
          ) : owners.data?.length ? (
            <ul className="mt-1 rounded-md border bg-background" data-testid="owner-results">
              {owners.data.map(owner => (
                <li key={owner.id}>
                  <button
                    type="button"
                    className="w-full px-3 py-1.5 text-left text-sm hover:bg-accent"
                    onClick={() => {
                      setOwnerId(String(owner.id));
                      setOwnerQuery(owner.name);
                    }}
                  >
                    {owner.name} <span className="text-xs text-muted-foreground">#{owner.id}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="flex items-end">
          <Button
            type="submit"
            disabled={create.isPending || !Number.isInteger(ownerIdNumber) || ownerIdNumber <= 0}
          >
            Create advertiser
          </Button>
        </div>
      </form>

      <ul className="space-y-2">
        {advertisers.length === 0 ? (
          <li className="text-sm text-muted-foreground">No advertisers yet.</li>
        ) : null}
        {advertisers.map(advertiser => (
          <li
            key={advertiser.id}
            className="flex flex-wrap items-center gap-3 rounded-lg border p-3"
            data-testid={`advertiser-${advertiser.id}`}
          >
            <div className="min-w-48 flex-1">
              <p className="font-medium">{advertiser.businessName}</p>
              <p className="text-xs text-muted-foreground">
                #{advertiser.id} · {advertiser.category.replace(/_/g, ' ')}
                {advertiser.statusReason ? ` · ${advertiser.statusReason}` : ''}
              </p>
            </div>
            <StatusBadge status={advertiser.status} />
            {advertiser.status === 'pending_review' || advertiser.status === 'suspended' ? (
              <Button
                size="sm"
                disabled={approve.isPending}
                onClick={() => approve.mutate({ advertiserId: advertiser.id })}
              >
                {advertiser.status === 'suspended' ? 'Reinstate' : 'Approve'}
              </Button>
            ) : null}
            {advertiser.status === 'approved' ? (
              <ReasonButton
                label="Suspend"
                onSubmit={reason => suspend.mutate({ advertiserId: advertiser.id, reason })}
              />
            ) : null}
            {advertiser.status === 'pending_review' ? (
              <ReasonButton
                label="Reject"
                onSubmit={reason => reject.mutate({ advertiserId: advertiser.id, reason })}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------

function SlotsTab() {
  const done = useDone();
  const slots = trpc.locationBillboard.admin.listSlots.useQuery();
  const [placeId, setPlaceId] = useState('');
  const toggle = trpc.locationBillboard.admin.setSlotEnabled.useMutation(done);
  const valid = PLACE_ID_REGEX.test(placeId.trim());
  // Price in rand, prefilled from the place tier default (suburb/city/province); editable.
  const tierDefault = trpc.locationBillboard.admin.slotPriceDefault.useQuery(
    { canonicalPlaceId: placeId.trim() },
    { enabled: valid },
  );
  const [priceRand, setPriceRand] = useState('');
  const defaultMinor = tierDefault.data?.defaultPriceMinor ?? null;
  useEffect(() => {
    setPriceRand(defaultMinor ? String(defaultMinor / 100) : '');
  }, [defaultMinor, placeId]);
  const priceMinor = Math.round(Number(priceRand) * 100);
  const priceValid = Number.isSafeInteger(priceMinor) && priceMinor > 0;

  return (
    <div className="space-y-6">
      <form
        className="flex flex-wrap items-end gap-3 rounded-lg border p-4"
        onSubmit={event => {
          event.preventDefault();
          toggle.mutate({ canonicalPlaceId: placeId.trim(), enabled: true, priceMinor });
        }}
      >
        <Field label="Canonical place id">
          <Input
            value={placeId}
            onChange={e => setPlaceId(e.target.value)}
            className={`w-72 ${inputClass}`}
          />
        </Field>
        <p className="min-h-9 self-end text-sm">
          {valid ? <PlaceName placeId={placeId.trim()} /> : null}
        </p>
        <Field
          label={`30-day price (R)${tierDefault.data?.tier ? `, ${tierDefault.data.tier} tier` : ''}`}
        >
          <Input
            inputMode="decimal"
            value={priceRand}
            onChange={e => setPriceRand(e.target.value)}
            className={`w-32 ${inputClass}`}
          />
        </Field>
        <Button type="submit" disabled={!valid || !priceValid || toggle.isPending}>
          Enable slot
        </Button>
      </form>

      <ul className="space-y-2">
        {slots.data?.length === 0 ? (
          <li className="text-sm text-muted-foreground">
            No slots yet. Exact place only; no parent or child expansion.
          </li>
        ) : null}
        {slots.data?.map(slot => (
          <li
            key={slot.canonicalPlaceId}
            className="flex flex-wrap items-center gap-3 rounded-lg border p-3"
          >
            <div className="min-w-48 flex-1 text-sm font-medium">
              <PlaceName placeId={slot.canonicalPlaceId} />
            </div>
            <StatusBadge status={slot.status} />
            <span
              className="text-sm font-medium"
              data-testid={`slot-price-${slot.canonicalPlaceId}`}
            >
              {slot.priceMinor
                ? `${formatRand(Number(slot.priceMinor))} / 30 days`
                : 'No price set'}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={toggle.isPending}
              onClick={() =>
                toggle.mutate({
                  canonicalPlaceId: slot.canonicalPlaceId,
                  enabled: slot.status !== 'enabled',
                })
              }
            >
              {slot.status === 'enabled' ? 'Disable' : 'Enable'}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Campaigns
// ---------------------------------------------------------------------------

function CreateDraftForm({ advertisers }: { advertisers: Advertiser[] }) {
  const done = useDone();
  const [advertiserId, setAdvertiserId] = useState('');
  const [placeId, setPlaceId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const create = trpc.locationBillboard.admin.createDraft.useMutation(done);
  const valid = Boolean(advertiserId) && PLACE_ID_REGEX.test(placeId.trim()) && Boolean(startsAt);

  return (
    <form
      className="grid gap-3 rounded-lg border p-4 md:grid-cols-4"
      onSubmit={event => {
        event.preventDefault();
        create.mutate({
          advertiserId: Number(advertiserId),
          canonicalPlaceId: placeId.trim(),
          startsAt: new Date(startsAt).toISOString(),
        });
      }}
    >
      <div className="md:col-span-4">
        <p className="text-sm font-semibold">Admin booking (override)</p>
        <p className="text-xs text-muted-foreground">
          Owners book and pay for themselves from their Advertising page. Use this only to book on
          an advertiser&apos;s behalf; the quote and invoice steps below are the operator path.
        </p>
      </div>
      <Field label="Advertiser">
        <select
          className={selectClass}
          value={advertiserId}
          onChange={e => setAdvertiserId(e.target.value)}
        >
          <option value="">Select</option>
          {advertisers.map(a => (
            <option key={a.id} value={a.id}>
              {a.businessName} ({a.status.replace(/_/g, ' ')})
            </option>
          ))}
        </select>
      </Field>
      <Field label="Canonical place id">
        <Input value={placeId} onChange={e => setPlaceId(e.target.value)} className={inputClass} />
      </Field>
      <Field label="Start (your local time, stored as UTC; runs 30 days)">
        <Input type="datetime-local" value={startsAt} onChange={e => setStartsAt(e.target.value)} />
      </Field>
      <div className="flex items-end gap-2">
        <Button type="submit" disabled={!valid || create.isPending}>
          Create draft
        </Button>
      </div>
      {PLACE_ID_REGEX.test(placeId.trim()) ? (
        <p className="text-sm md:col-span-4">
          <PlaceName placeId={placeId.trim()} />
        </p>
      ) : null}
    </form>
  );
}

function QuoteForm({ campaignId }: { campaignId: number }) {
  const done = useDone();
  const [rand, setRand] = useState('');
  const [expires, setExpires] = useState('');
  const quote = trpc.locationBillboard.admin.quote.useMutation(done);
  const cents = Math.round(Number(rand) * 100);
  const valid = Number.isFinite(cents) && cents > 0 && Boolean(expires);
  return (
    <span className="inline-flex flex-wrap items-end gap-2">
      <Field label="Quote amount (ZAR)">
        <Input
          className="h-8 w-32"
          inputMode="decimal"
          value={rand}
          onChange={e => setRand(e.target.value)}
        />
      </Field>
      <Field label="Quote valid until">
        <Input
          className="h-8"
          type="datetime-local"
          value={expires}
          onChange={e => setExpires(e.target.value)}
        />
      </Field>
      <Button
        size="sm"
        disabled={!valid || quote.isPending}
        onClick={() =>
          quote.mutate({
            campaignId,
            amountCents: cents,
            holdExpiresAt: new Date(expires).toISOString(),
          })
        }
      >
        Quote and reserve
      </Button>
    </span>
  );
}

function CreativeEditor({ campaign, placeName }: { campaign: Campaign; placeName: string }) {
  const done = useDone();
  const upload = trpc.locationBillboard.admin.uploadImage.useMutation();
  const setCreative = trpc.locationBillboard.admin.setCreative.useMutation(done);
  const [type, setType] = useState<'artwork' | 'structured'>('artwork');
  const [imageKey, setImageKey] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [altText, setAltText] = useState('');
  const [headline, setHeadline] = useState('');
  const [body, setBody] = useState('');
  const [ctaLabel, setCtaLabel] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const contentBase64 = await fileToBase64(file);
      const result = await upload.mutateAsync({
        mimeType: file.type,
        sizeBytes: file.size,
        contentBase64,
      });
      setImageKey(result.key);
      setPreviewUrl(URL.createObjectURL(file));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Upload failed');
    }
  };

  // Full artwork needs the image; structured can go without one (the server
  // schema makes imageKey optional for structured).
  const ready =
    Boolean(ctaUrl.trim()) &&
    (type === 'artwork'
      ? Boolean(imageKey) && Boolean(altText.trim())
      : Boolean(headline.trim() && body.trim() && ctaLabel.trim()));
  const canPreview = type === 'artwork' ? Boolean(previewUrl) : Boolean(headline.trim());

  return (
    <div
      className="space-y-3 rounded-lg border bg-muted/30 p-3"
      data-testid={`creative-editor-${campaign.id}`}
    >
      <p className="text-sm font-medium">
        Creative{' '}
        {campaign.creativeStatus !== 'none' ? `(currently ${campaign.creativeStatus})` : ''}
        {campaign.creativeRejectionReason ? ` - rejected: ${campaign.creativeRejectionReason}` : ''}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-3">
          <Field label="Type">
            <select
              className={selectClass}
              value={type}
              onChange={e => setType(e.target.value as 'artwork' | 'structured')}
            >
              <option value="artwork">Full artwork (16:5)</option>
              <option value="structured">Structured (headline, copy, CTA, optional image)</option>
            </select>
          </Field>
          <Field
            label={
              type === 'artwork'
                ? 'Image (JPEG, PNG or WebP, 5 MB max)'
                : 'Image, optional (JPEG, PNG or WebP, 5 MB max)'
            }
          >
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={e => void onFile(e.target.files?.[0])}
            />
          </Field>
          {type === 'artwork' ? (
            <Field label="Alt text">
              <Input value={altText} maxLength={200} onChange={e => setAltText(e.target.value)} />
            </Field>
          ) : (
            <>
              <Field label="Headline (70 max)">
                <Input
                  value={headline}
                  maxLength={70}
                  onChange={e => setHeadline(e.target.value)}
                />
              </Field>
              <Field label="Supporting copy (160 max)">
                <Input value={body} maxLength={160} onChange={e => setBody(e.target.value)} />
              </Field>
              <Field label="Button label (30 max)">
                <Input
                  value={ctaLabel}
                  maxLength={30}
                  onChange={e => setCtaLabel(e.target.value)}
                />
              </Field>
            </>
          )}
          <Field label="Destination (https only)">
            <Input
              value={ctaUrl}
              maxLength={2048}
              onChange={e => setCtaUrl(e.target.value)}
              placeholder="https://"
            />
          </Field>
          <Button
            size="sm"
            disabled={!ready || setCreative.isPending}
            onClick={() =>
              setCreative.mutate({
                campaignId: campaign.id,
                ctaUrl: ctaUrl.trim(),
                creative:
                  type === 'artwork'
                    ? { type, imageKey, altText: altText.trim() }
                    : {
                        type,
                        imageKey: imageKey || null,
                        headline: headline.trim(),
                        body: body.trim(),
                        ctaLabel: ctaLabel.trim(),
                      },
              })
            }
          >
            Submit creative
          </Button>
        </div>
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">Live preview</p>
          {canPreview ? (
            <LocationBillboard
              testId={`billboard-preview-${campaign.id}`}
              placeName={placeName}
              campaign={{
                id: campaign.id,
                advertiserName: campaign.advertiserName,
                creativeType: type,
                headline: headline || null,
                body: body || null,
                ctaLabel: ctaLabel || null,
                altText: altText || null,
                imageUrl: previewUrl || null,
                clickHref: '/api/billboard/click/0',
              }}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              {type === 'artwork'
                ? 'Upload an image to preview.'
                : 'Enter a headline to preview. The image is optional.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function ReportPanel({ campaignId }: { campaignId: number }) {
  const report = trpc.locationBillboard.admin.report.useQuery({ campaignId });
  if (!report.data) return <p className="text-sm text-muted-foreground">Loading report</p>;
  return (
    <div className="rounded-lg border p-3 text-sm" data-testid={`report-${campaignId}`}>
      <p className="font-medium">Clicks (deduplicated): {report.data.totalClicks}</p>
      <ul className="mt-1 text-xs text-muted-foreground">
        {report.data.byDay.length === 0 ? <li>No clicks yet.</li> : null}
        {report.data.byDay.map(row => (
          <li key={row.day}>
            {row.day}: {row.clicks}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">{REPORT_LABEL}</p>
    </div>
  );
}

function CampaignCard({
  campaign,
  advertiser,
  productEnabled,
}: {
  campaign: Campaign;
  advertiser: Advertiser | undefined;
  productEnabled: boolean | undefined;
}) {
  const done = useDone();
  const [showCreative, setShowCreative] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const issueInvoice = trpc.locationBillboard.admin.issueInvoice.useMutation(done);
  const approveCreative = trpc.locationBillboard.admin.approveCreative.useMutation(done);
  const rejectCreative = trpc.locationBillboard.admin.rejectCreative.useMutation(done);
  const schedule = trpc.locationBillboard.admin.schedule.useMutation(done);
  const activate = trpc.locationBillboard.admin.activate.useMutation(done);
  const pause = trpc.locationBillboard.admin.pause.useMutation(done);
  const resume = trpc.locationBillboard.admin.resume.useMutation(done);
  const end = trpc.locationBillboard.admin.end.useMutation(done);
  const cancel = trpc.locationBillboard.admin.cancel.useMutation(done);
  const place = trpc.placeAuthority.resolveSearchPlace.useQuery(
    { placeId: campaign.canonicalPlaceId },
    { retry: false, staleTime: 300_000 },
  );

  const actions = useMemo(() => allowedBillboardActions(campaign), [campaign]);
  const id = campaign.id;
  const checklist = billboardChecklist({
    advertiserStatus: advertiser?.status,
    invoiceStatus: campaign.invoice?.status ?? null,
    creativeStatus: campaign.creativeStatus,
    startsAt: campaign.startsAt,
    endsAt: campaign.endsAt,
    productEnabled,
  });
  const scheduleBlock = actions.has('schedule')
    ? billboardScheduleBlockReason({ campaign, advertiserStatus: advertiser?.status })
    : null;

  return (
    <li className="space-y-3 rounded-lg border p-4" data-testid={`campaign-${id}`}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-56 flex-1">
          <p className="font-medium">
            #{id} · {campaign.advertiserName}
          </p>
          <p className="text-sm text-muted-foreground">
            <PlaceName placeId={campaign.canonicalPlaceId} /> · {String(campaign.startsAt)} to{' '}
            {String(campaign.endsAt)} UTC
          </p>
        </div>
        <StatusBadge status={campaign.effectiveStatus} />
        <span className="text-xs text-muted-foreground">creative:</span>
        <StatusBadge status={campaign.creativeStatus} />
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" data-testid={`checklist-${id}`}>
        {checklist.map(item => (
          <li key={item.key} className={item.ok ? 'text-emerald-700' : 'text-amber-700'}>
            {item.ok ? '✓' : '✗'} {item.label}
          </li>
        ))}
      </ul>

      {campaign.quoteAmountCents ? (
        <p className="text-sm">
          Quote:{' '}
          {campaign.quoteCurrency === 'ZAR'
            ? formatRand(campaign.quoteAmountCents)
            : `${campaign.quoteCurrency} ${(campaign.quoteAmountCents / 100).toFixed(2)}`}
          {campaign.holdExpiresAt ? ` (valid until ${String(campaign.holdExpiresAt)} UTC)` : ''}
        </p>
      ) : null}
      {campaign.invoice ? (
        <p className="text-sm">
          Invoice {campaign.invoice.invoiceNumber} · reference{' '}
          <span className="font-mono">{campaign.invoice.paymentReference}</span> ·{' '}
          {campaign.invoice.status}.{' '}
          <a className="underline" href="/admin/finance">
            Open finance queue
          </a>
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {actions.has('quote') ? <QuoteForm campaignId={id} /> : null}
        {actions.has('issueInvoice') ? (
          <Button
            size="sm"
            disabled={issueInvoice.isPending}
            onClick={() => issueInvoice.mutate({ campaignId: id })}
          >
            Issue invoice
          </Button>
        ) : null}
        {actions.has('setCreative') ? (
          <Button size="sm" variant="outline" onClick={() => setShowCreative(v => !v)}>
            {showCreative ? 'Hide creative editor' : 'Creative'}
          </Button>
        ) : null}
        {actions.has('approveCreative') ? (
          <Button
            size="sm"
            disabled={approveCreative.isPending}
            onClick={() => approveCreative.mutate({ campaignId: id })}
          >
            Approve creative
          </Button>
        ) : null}
        {actions.has('rejectCreative') ? (
          <ReasonButton
            label="Reject creative"
            onSubmit={reason => rejectCreative.mutate({ campaignId: id, reason })}
          />
        ) : null}
        {actions.has('schedule') ? (
          <Button
            size="sm"
            disabled={schedule.isPending || Boolean(scheduleBlock)}
            title={scheduleBlock ?? undefined}
            onClick={() => schedule.mutate({ campaignId: id })}
          >
            Schedule{scheduleBlock ? ` (blocked: ${scheduleBlock})` : ''}
          </Button>
        ) : null}
        {actions.has('activate') ? (
          <Button
            size="sm"
            disabled={activate.isPending}
            onClick={() => activate.mutate({ campaignId: id })}
          >
            Activate
          </Button>
        ) : null}
        {actions.has('pause') ? (
          <Button
            size="sm"
            variant="outline"
            disabled={pause.isPending}
            onClick={() => pause.mutate({ campaignId: id })}
          >
            Pause
          </Button>
        ) : null}
        {actions.has('resume') ? (
          <Button
            size="sm"
            disabled={resume.isPending}
            onClick={() => resume.mutate({ campaignId: id })}
          >
            Resume
          </Button>
        ) : null}
        {actions.has('end') ? (
          <Button
            size="sm"
            variant="outline"
            disabled={end.isPending}
            onClick={() => end.mutate({ campaignId: id })}
          >
            End
          </Button>
        ) : null}
        {actions.has('cancel') ? (
          <ReasonButton
            label="Cancel"
            onSubmit={reason => cancel.mutate({ campaignId: id, reason })}
          />
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => setShowReport(v => !v)}>
          {showReport ? 'Hide report' : 'Click report'}
        </Button>
      </div>

      {showCreative && actions.has('setCreative') ? (
        <CreativeEditor
          campaign={campaign}
          placeName={place.data?.label ?? campaign.canonicalPlaceId}
        />
      ) : null}
      {showReport ? <ReportPanel campaignId={id} /> : null}
    </li>
  );
}

function CampaignsTab({ advertisers }: { advertisers: Advertiser[] }) {
  const campaigns = trpc.locationBillboard.admin.listCampaigns.useQuery();
  const status = trpc.locationBillboard.admin.status.useQuery();
  const byId = new Map(advertisers.map(a => [a.id, a]));
  return (
    <div className="space-y-6">
      <CreateDraftForm advertisers={advertisers} />
      <ul className="space-y-3">
        {campaigns.data?.length === 0 ? (
          <li className="text-sm text-muted-foreground">No campaigns yet.</li>
        ) : null}
        {campaigns.data?.map(campaign => (
          <CampaignCard
            key={campaign.id}
            campaign={campaign}
            advertiser={byId.get(campaign.advertiserId)}
            productEnabled={status.data?.productEnabled}
          />
        ))}
      </ul>
    </div>
  );
}

export default function BillboardsAdminPage() {
  const advertisers = trpc.locationBillboard.admin.listAdvertisers.useQuery();
  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Location billboards</h1>
        <p className="text-sm text-muted-foreground">
          Operator console. The server enforces every rule; buttons only show what can apply.
        </p>
      </div>
      <Tabs defaultValue="campaigns">
        <TabsList>
          <TabsTrigger value="advertisers">Advertisers</TabsTrigger>
          <TabsTrigger value="slots">Slots</TabsTrigger>
          <TabsTrigger value="campaigns">Campaigns</TabsTrigger>
        </TabsList>
        <TabsContent value="advertisers" className="pt-4">
          <AdvertisersTab advertisers={advertisers.data ?? []} />
        </TabsContent>
        <TabsContent value="slots" className="pt-4">
          <SlotsTab />
        </TabsContent>
        <TabsContent value="campaigns" className="pt-4">
          <CampaignsTab advertisers={advertisers.data ?? []} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
