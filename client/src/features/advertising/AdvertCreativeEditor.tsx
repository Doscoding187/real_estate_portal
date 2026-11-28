import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { trpc } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LocationBillboard } from '@/components/location/LocationBillboard';
import { fileToBase64 } from '@/lib/fileBase64';

export type EditableAdvert = {
  id: number;
  advertiserName: string;
  creativeStatus: string;
  creativeRejectionReason: string | null;
  creativeType?: string | null;
  creative?: unknown;
  ctaUrl?: string | null;
};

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
  return {
    type: (advert.creativeType === 'structured' ? 'structured' : 'artwork') as
      | 'artwork'
      | 'structured',
    imageKey: text('imageKey'),
    altText: text('altText'),
    headline: text('headline'),
    body: text('body'),
    ctaLabel: text('ctaLabel'),
    ctaUrl: advert.ctaUrl ?? '',
  };
}

/** Owner-side advert editor: artwork or structured, live preview with the disclosure, submit for review. */
export function AdvertCreativeEditor({
  advert,
  placeName,
}: {
  advert: EditableAdvert;
  placeName: string;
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
  const initial = initialFrom(advert);
  const [type, setType] = useState(initial.type);
  const [imageKey, setImageKey] = useState(initial.imageKey);
  const [previewUrl, setPreviewUrl] = useState('');
  const [altText, setAltText] = useState(initial.altText);
  const [headline, setHeadline] = useState(initial.headline);
  const [body, setBody] = useState(initial.body);
  const [ctaLabel, setCtaLabel] = useState(initial.ctaLabel);
  const [ctaUrl, setCtaUrl] = useState(initial.ctaUrl);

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

  const ready =
    Boolean(ctaUrl.trim()) &&
    (type === 'artwork'
      ? Boolean(imageKey) && Boolean(altText.trim())
      : Boolean(headline.trim() && body.trim() && ctaLabel.trim()));
  const canPreview = type === 'artwork' ? Boolean(previewUrl) : Boolean(headline.trim());
  const resubmitting = advert.creativeStatus !== 'none';

  return (
    <section
      className="space-y-4 rounded-xl border bg-card p-4 md:p-5"
      data-testid="advert-creative-editor"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">Your advert</h3>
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
      {advert.creativeStatus === 'approved' ? (
        <p className="text-sm text-muted-foreground">
          Editing an approved advert sends it back to review.
        </p>
      ) : null}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-3">
          <Field label="Format">
            <select
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={type}
              onChange={e => setType(e.target.value as 'artwork' | 'structured')}
            >
              <option value="artwork">Full artwork (16:5)</option>
              <option value="structured">
                Structured (headline, copy, button, optional image)
              </option>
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
              aria-label="Advert image"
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
            disabled={!ready || submit.isPending}
            onClick={() =>
              submit.mutate({
                campaignId: advert.id,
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
            {submit.isPending
              ? 'Submitting'
              : resubmitting
                ? 'Resubmit for review'
                : 'Submit for review'}
          </Button>
        </div>
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">
            Live preview (shown on the area guide)
          </p>
          {canPreview ? (
            <LocationBillboard
              testId={`advert-preview-${advert.id}`}
              preview
              placeName={placeName}
              campaign={{
                id: advert.id,
                advertiserName: advert.advertiserName,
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
            <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
              {type === 'artwork'
                ? 'Upload an image to preview.'
                : 'Enter a headline to preview. The image is optional.'}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
