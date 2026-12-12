import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { trpc } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LocationBillboard } from '@/components/location/LocationBillboard';
import { fileToBase64 } from '@/lib/fileBase64';
import { billboardRatioWarning, readImageSize } from './imageSize';
import type { AdvertisingOwnerKind } from './advertisingUtils';

export type EditableAdvert = {
  id: number;
  advertiserName: string;
  creativeStatus: string;
  creativeRejectionReason: string | null;
  creativeType?: string | null;
  creative?: unknown;
  ctaUrl?: string | null;
  destinationKind?: string | null;
  destinationEntityType?: string | null;
  destinationEntityId?: number | null;
  destinationLabel?: string | null;
  destinationUnpublished?: boolean;
};

type EntityType = 'development' | 'listing' | 'agency_profile' | 'agent_profile';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
    </label>
  );
}

const STATUS_COPY: Record<string, string> = {
  none: 'No advert yet',
  submitted: 'In review',
  approved: 'Approved',
  rejected: 'Changes requested',
};

function initialFrom(advert: EditableAdvert) {
  const raw = (advert.creative ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof raw[key] === 'string' ? (raw[key] as string) : '');
  const isImage = advert.creativeType === 'artwork';
  return {
    imageKey: isImage ? text('imageKey') : '',
    mobileImageKey: isImage ? text('mobileImageKey') : '',
    altText: isImage ? text('altText') : '',
    legacyText: advert.creativeType === 'structured',
    destination:
      advert.destinationKind === 'internal' &&
      advert.destinationEntityType &&
      advert.destinationEntityId
        ? `${advert.destinationEntityType}:${advert.destinationEntityId}`
        : '',
    mode: (advert.destinationKind === 'internal' ? 'internal' : 'external') as
      | 'internal'
      | 'external',
    ctaUrl: advert.ctaUrl ?? '',
  };
}

function HelpPanel() {
  return (
    <aside
      className="space-y-2 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground"
      data-testid="billboard-help"
    >
      <p className="font-semibold text-foreground">Make a designed image</p>
      <ul className="list-disc space-y-1 pl-4">
        <li>Desktop image (required): 1600 x 500 px (16:5), JPEG, PNG or WebP, up to 5 MB.</li>
        <li>
          Mobile image (optional): 1080 x 1350 px (4:5). Without one, the desktop image is used and
          cropped to fit.
        </li>
        <li>Design it in Canva or any design tool: start from a custom size of 1600 x 500 px.</li>
        <li>
          Keep important text inside the central safe area (about 10% margin on the sides and
          bottom, shown as the dashed box on the preview).
        </li>
        <li>The whole image is the link. Don&apos;t draw buttons.</li>
        <li>
          On desktop the site menu sits over the top of your banner: keep logos and text out of the
          top 15% (about 75px of 500).
        </li>
      </ul>
    </aside>
  );
}

/** Owner-side image billboard editor: designed image, destination, live preview, submit for review. */
export function AdvertCreativeEditor({
  advert,
  placeName,
  ownerContext,
}: {
  advert: EditableAdvert;
  placeName: string;
  ownerContext?: { kind: AdvertisingOwnerKind; ownerId: number };
}) {
  const utils = trpc.useUtils();
  const upload = trpc.locationBillboard.workspace.uploadImage.useMutation();
  const submit = trpc.locationBillboard.workspace.submitCreative.useMutation({
    onSuccess: async () => {
      await utils.locationBillboard.workspace.invalidate();
      toast.success('Advert submitted for review.');
    },
    onError: error => toast.error(error.message),
  });
  const options = trpc.locationBillboard.workspace.destinationOptions.useQuery(
    { ownerContext: ownerContext! },
    { enabled: Boolean(ownerContext), retry: false },
  );
  const initial = initialFrom(advert);
  const [imageKey, setImageKey] = useState(initial.imageKey);
  const [previewUrl, setPreviewUrl] = useState('');
  const [mobileImageKey, setMobileImageKey] = useState(initial.mobileImageKey);
  const [mobilePreviewUrl, setMobilePreviewUrl] = useState('');
  const [altText, setAltText] = useState(initial.altText);
  const [mode, setMode] = useState(initial.mode);
  const [destination, setDestination] = useState(initial.destination);
  const [ctaUrl, setCtaUrl] = useState(initial.ctaUrl);
  const [warnings, setWarnings] = useState<{ desktop: string | null; mobile: string | null }>({
    desktop: null,
    mobile: null,
  });

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);
  useEffect(() => {
    return () => {
      if (mobilePreviewUrl) URL.revokeObjectURL(mobilePreviewUrl);
    };
  }, [mobilePreviewUrl]);

  const onFile = async (kind: 'desktop' | 'mobile', file: File | undefined) => {
    if (!file) return;
    const size = await readImageSize(file);
    setWarnings(current => ({ ...current, [kind]: billboardRatioWarning(kind, size) }));
    try {
      const contentBase64 = await fileToBase64(file);
      const result = await upload.mutateAsync({
        mimeType: file.type,
        sizeBytes: file.size,
        contentBase64,
        kind,
      });
      if (kind === 'desktop') {
        setImageKey(result.key);
        setPreviewUrl(URL.createObjectURL(file));
      } else {
        setMobileImageKey(result.key);
        setMobilePreviewUrl(URL.createObjectURL(file));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Upload failed');
    }
  };

  const destinationReady =
    mode === 'internal' ? Boolean(destination) : /^https:\/\//i.test(ctaUrl.trim());
  const ready = Boolean(imageKey) && Boolean(altText.trim()) && destinationReady;
  const resubmitting = advert.creativeStatus !== 'none';

  const onSubmit = () => {
    const [entityType, entityId] = destination.split(':');
    submit.mutate({
      campaignId: advert.id,
      creative: {
        type: 'artwork',
        imageKey,
        mobileImageKey: mobileImageKey || null,
        altText: altText.trim(),
      },
      ...(mode === 'internal'
        ? {
            destination: {
              kind: 'internal' as const,
              entityType: entityType as EntityType,
              entityId: Number(entityId),
            },
          }
        : { ctaUrl: ctaUrl.trim() }),
    });
  };

  return (
    <section
      className="space-y-4 rounded-xl border bg-card p-4 md:p-5"
      data-testid="advert-creative-editor"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">Your image billboard</h3>
        <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
          {STATUS_COPY[advert.creativeStatus] ?? advert.creativeStatus}
        </span>
      </div>
      {advert.creativeStatus === 'rejected' && advert.creativeRejectionReason ? (
        <p
          className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
          data-testid="creative-rejected-reason"
        >
          Changes requested: {advert.creativeRejectionReason}
        </p>
      ) : null}
      {advert.destinationUnpublished ? (
        <p
          className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
          data-testid="destination-unpublished-warning"
        >
          Your billboard&apos;s link is no longer valid (the page is unpublished or no longer
          yours), so your billboard is not being shown. Choose another page below and resubmit.
        </p>
      ) : null}
      {initial.legacyText ? (
        <p className="text-sm text-muted-foreground" data-testid="legacy-text-note">
          Your current advert uses the older text format. Upload a designed image to replace it.
        </p>
      ) : null}
      {advert.creativeStatus === 'approved' ? (
        <p className="text-sm text-muted-foreground">
          Editing an approved advert sends it back to review.
        </p>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-3">
          <Field label="Desktop image (required, 1600 x 500 px)">
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Desktop image"
              onChange={e => void onFile('desktop', e.target.files?.[0])}
            />
          </Field>
          {warnings.desktop ? (
            <p className="text-xs text-amber-700" data-testid="desktop-image-warning">
              {warnings.desktop}
            </p>
          ) : null}
          <Field label="Mobile image (optional, 1080 x 1350 px)">
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Mobile image"
              onChange={e => void onFile('mobile', e.target.files?.[0])}
            />
          </Field>
          {warnings.mobile ? (
            <p className="text-xs text-amber-700" data-testid="mobile-image-warning">
              {warnings.mobile}
            </p>
          ) : null}
          <Field label="Alt text (describe the image, required)">
            <Input value={altText} maxLength={200} onChange={e => setAltText(e.target.value)} />
          </Field>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Where should the billboard link to?</legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`dest-${advert.id}`}
                checked={mode === 'internal'}
                onChange={() => setMode('internal')}
              />
              A page on Property Listify
            </label>
            {mode === 'internal' ? (
              <select
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                aria-label="Your page on Property Listify"
                value={destination}
                onChange={e => setDestination(e.target.value)}
              >
                <option value="">Choose a published page</option>
                {(options.data ?? []).map(option => (
                  <option
                    key={`${option.entityType}:${option.entityId}`}
                    value={`${option.entityType}:${option.entityId}`}
                  >
                    {option.label}
                  </option>
                ))}
              </select>
            ) : null}
            {mode === 'internal' && options.data && options.data.length === 0 ? (
              <p className="text-xs text-muted-foreground" data-testid="no-destination-pages">
                You have no published pages yet. Publish one, or link to your own website.
              </p>
            ) : null}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`dest-${advert.id}`}
                checked={mode === 'external'}
                onChange={() => setMode('external')}
              />
              My own website
            </label>
            {mode === 'external' ? (
              <Input
                value={ctaUrl}
                maxLength={2048}
                onChange={e => setCtaUrl(e.target.value)}
                placeholder="https://"
                aria-label="Website address (https only)"
              />
            ) : null}
          </fieldset>

          <Button disabled={!ready || submit.isPending} onClick={onSubmit}>
            {submit.isPending
              ? 'Submitting'
              : resubmitting
                ? 'Resubmit for review'
                : 'Submit for review'}
          </Button>
        </div>
        <div className="space-y-3">
          <p className="text-xs font-medium text-muted-foreground">
            Live preview (shown on the area guide)
          </p>
          {previewUrl ? (
            <div className="relative" data-testid="billboard-preview-wrap">
              <LocationBillboard
                testId={`advert-preview-${advert.id}`}
                placeName={placeName}
                preview
                campaign={{
                  id: advert.id,
                  advertiserName: advert.advertiserName,
                  creativeType: 'artwork',
                  headline: null,
                  body: null,
                  ctaLabel: null,
                  altText: altText || null,
                  imageUrl: previewUrl,
                  mobileImageUrl: mobilePreviewUrl || null,
                  clickHref: '/api/billboard/click/0',
                }}
              />
              {/* Same box as the image (16:5, top-left); the dashed box is inset 15% at the top (site menu) and 10% on the other edges. */}
              <div
                aria-hidden="true"
                data-testid="safe-area-overlay"
                className="pointer-events-none absolute left-0 right-0 top-0"
                style={{ aspectRatio: '16 / 5' }}
              >
                <div
                  data-testid="safe-area-box"
                  className="absolute rounded border border-dashed border-white/80 shadow-[0_0_0_1px_rgba(0,0,0,0.35)]"
                  style={{ top: '15%', right: '10%', bottom: '10%', left: '10%' }}
                />
              </div>
            </div>
          ) : (
            <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
              Upload your desktop image to preview.
            </p>
          )}
          <HelpPanel />
        </div>
      </div>
    </section>
  );
}
