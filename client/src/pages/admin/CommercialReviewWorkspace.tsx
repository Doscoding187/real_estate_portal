import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { trpc } from '@/lib/trpc';
import { toast } from 'sonner';

const money = (minor?: number | null) =>
  minor == null
    ? 'To confirm'
    : `R ${(minor / 100).toLocaleString('en-ZA', { maximumFractionDigits: 0 })}`;

const words = (value: string) => value.replace(/_/g, ' ');

/** Commercial approvals: approve, request changes (reason) or reject (reason). */
export default function CommercialReviewWorkspace() {
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const queue = trpc.commercial.reviewQueue.useQuery();
  const utils = trpc.useUtils();
  const review = trpc.commercial.review.useMutation({
    onSuccess: () => {
      void queue.refetch();
      void utils.admin.getAdminActionItems.invalidate();
    },
  });

  const act = async (listingId: number, action: 'approve' | 'request_changes' | 'reject') => {
    const reason = reasons[listingId]?.trim();
    if (action !== 'approve' && !reason) {
      toast.error('Give the supplier a specific reason first.');
      return;
    }
    try {
      await review.mutateAsync({ listingId, action, reason: reason || undefined });
      setReasons(current => ({ ...current, [listingId]: '' }));
      toast.success(
        action === 'approve'
          ? 'Commercial listing approved and live.'
          : action === 'request_changes'
            ? 'Changes requested.'
            : 'Listing rejected.',
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Review action could not be completed.');
    }
  };

  return (
    <main className="space-y-6">
      <p className="text-sm text-slate-600">
        Commercial approval is separate from generic listing approval. Check the place, space, rent
        and VAT before approving.
      </p>
      {queue.isLoading ? <p className="text-sm text-slate-500">Loading Commercial submissions…</p> : null}
      {queue.error ? (
        <p role="alert" className="rounded border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
          {queue.error.message}
        </p>
      ) : null}
      {queue.data && queue.data.length === 0 ? (
        <p className="text-sm text-slate-500">No Commercial submissions are waiting for review.</p>
      ) : null}
      {queue.data?.map(item => (
        <Card key={item.listingId}>
          <CardHeader>
            <CardTitle>{item.title}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {item.needsLink ? (
              <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-2 text-amber-900">
                Needs link: this listing has no active asset, space and availability record. It cannot be
                approved until it is relinked. You can still request changes or reject it.
              </p>
            ) : null}
            <div className="grid gap-2 md:grid-cols-2">
              <p>
                <b>Place:</b> {item.locality}, {item.province}
              </p>
              <p>
                <b>Supplier:</b> {item.agentName || 'Agency principal'}
              </p>
              <p>
                <b>Space:</b>{' '}
                {item.needsLink
                  ? 'Not linked'
                  : `${words(item.useType ?? '')} · ${item.assetName} · ${item.spaceIdentifier} · ${Number(
                      item.rentableAreaM2,
                    ).toLocaleString('en-ZA')} m²`}
              </p>
              <p>
                <b>Availability:</b> {item.availability?.label ?? 'Not linked'}
                {item.availability?.occupationDate ? ` ${String(item.availability.occupationDate).slice(0, 10)}` : ''}
              </p>
              <p>
                <b>Pricing:</b>{' '}
                {item.pricingMode ? `${words(item.pricingMode)} · VAT ${words(item.vatTreatment ?? 'unknown')}` : 'Not linked'}
              </p>
              <p>
                <b>Marketing media:</b> {item.marketing.completedMediaCount} confirmed
              </p>
            </div>
            <ul className="list-disc pl-5">
              {item.economics.map(row => (
                <li key={row.componentCode}>
                  {words(row.componentCode)}: {words(row.valueState)}
                  {row.amountMinor != null
                    ? ` · ${money(row.amountMinor)}${row.chargeBasis ? ` (${words(row.chargeBasis)})` : ''}`
                    : ''}
                </li>
              ))}
            </ul>
            {item.description ? (
              <p className="whitespace-pre-wrap text-slate-700">{item.description}</p>
            ) : null}
            <Textarea
              value={reasons[item.listingId] ?? ''}
              onChange={event =>
                setReasons(current => ({ ...current, [item.listingId]: event.target.value }))
              }
              placeholder="Required for changes requested or rejection. Be specific and actionable."
              aria-label={`Reason for ${item.title}`}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={review.isPending || item.needsLink}
                onClick={() => act(item.listingId, 'approve')}
              >
                Approve
              </Button>
              <Button
                variant="outline"
                disabled={review.isPending}
                onClick={() => act(item.listingId, 'request_changes')}
              >
                Request changes
              </Button>
              <Button
                variant="destructive"
                disabled={review.isPending}
                onClick={() => act(item.listingId, 'reject')}
              >
                Reject
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}
    </main>
  );
}
