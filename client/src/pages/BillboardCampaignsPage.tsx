import { useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/_core/hooks/useAuth';
import { trpc, type RouterOutputs } from '@/lib/trpc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ListingNavbar } from '@/components/ListingNavbar';
import { Footer } from '@/components/Footer';
import { fileToBase64 } from '@/lib/fileBase64';

type MyCampaign = RouterOutputs['locationBillboard']['mine']['listCampaigns'][number];

function money(minor: number, currency: string) {
  return `${currency} ${(minor / 100).toFixed(2)}`;
}

const PAYABLE = ['issued', 'submitted', 'partially_paid', 'overdue'];

function PaymentPanel({ campaign }: { campaign: MyCampaign }) {
  const invoice = campaign.invoice;
  const utils = trpc.useUtils();
  const details = trpc.locationBillboard.mine.getCampaign.useQuery(
    { campaignId: campaign.id },
    { enabled: Boolean(invoice), retry: false },
  );
  const submit = trpc.locationBillboard.mine.submitPaymentProof.useMutation({
    onSuccess: async () => {
      await utils.locationBillboard.mine.invalidate();
      toast.success('Proof submitted. Finance will review it.');
    },
    onError: error => toast.error(error.message),
  });
  const [file, setFile] = useState<File | null>(null);
  const [bankReference, setBankReference] = useState('');
  const [payerName, setPayerName] = useState('');
  if (!invoice) return null;

  const bank = details.data?.bankDetails;
  const canSubmit = PAYABLE.includes(invoice.status);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file) return;
    try {
      const contentBase64 = await fileToBase64(file);
      await submit.mutateAsync({
        invoiceId: invoice.id,
        amount: invoice.amountDue,
        bankReference: bankReference.trim() || undefined,
        payerName: payerName.trim() || undefined,
        paymentDate: new Date().toISOString().slice(0, 10),
        file: { filename: file.name, mimeType: file.type, sizeBytes: file.size, contentBase64 },
      });
      setFile(null);
    } catch {
      // Surfaced by the mutation's onError toast.
    }
  };

  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-3 text-sm">
      {bank ? (
        <dl
          className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1"
          data-testid={`bank-${campaign.id}`}
        >
          <dt className="text-muted-foreground">Account name</dt>
          <dd>{bank.accountName}</dd>
          <dt className="text-muted-foreground">Bank</dt>
          <dd>{bank.bankName}</dd>
          <dt className="text-muted-foreground">Branch code</dt>
          <dd>{bank.branchCode}</dd>
          <dt className="text-muted-foreground">Account number</dt>
          <dd>{bank.accountNumber}</dd>
          <dt className="text-muted-foreground">Reference</dt>
          <dd className="font-mono">{invoice.paymentReference}</dd>
        </dl>
      ) : null}
      {bank?.configurationMessage ? (
        <p className="text-xs text-amber-700">{bank.configurationMessage}</p>
      ) : null}
      {campaign.proofPending ? (
        <p className="font-medium" data-testid={`proof-received-${campaign.id}`}>
          Proof received. Finance is reviewing it.
        </p>
      ) : canSubmit ? (
        <form className="space-y-2" onSubmit={onSubmit}>
          <p className="font-medium">Upload proof of payment</p>
          <Input
            placeholder="Bank reference (optional)"
            value={bankReference}
            maxLength={120}
            onChange={e => setBankReference(e.target.value)}
          />
          <Input
            placeholder="Payer name (optional)"
            value={payerName}
            maxLength={160}
            onChange={e => setPayerName(e.target.value)}
          />
          <input
            type="file"
            accept="application/pdf,image/png,image/jpeg"
            aria-label="Proof of payment file"
            onChange={e => setFile(e.target.files?.[0] ?? null)}
          />
          <Button type="submit" size="sm" disabled={!file || submit.isPending}>
            {submit.isPending
              ? 'Submitting'
              : `Submit proof for ${money(invoice.amountDue, invoice.currency)}`}
          </Button>
        </form>
      ) : null}
    </div>
  );
}

export default function BillboardCampaignsPage() {
  const { isAuthenticated, loading } = useAuth();
  const campaigns = trpc.locationBillboard.mine.listCampaigns.useQuery(undefined, {
    enabled: isAuthenticated,
    retry: false,
  });

  return (
    <div className="min-h-screen bg-background pt-16">
      <ListingNavbar neutralSearch />
      <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-10">
        <h1 className="text-2xl font-semibold">My billboard campaigns</h1>
        {loading ? null : !isAuthenticated ? (
          <p>
            <a className="underline" href="/login">
              Sign in
            </a>{' '}
            to see your campaigns.
          </p>
        ) : campaigns.isError ? (
          <p className="text-sm text-muted-foreground">Your campaigns could not be loaded.</p>
        ) : campaigns.data?.length === 0 ? (
          <p className="text-sm text-muted-foreground">You have no billboard campaigns.</p>
        ) : (
          <ul className="space-y-4">
            {campaigns.data?.map(campaign => (
              <li
                key={campaign.id}
                className="space-y-3 rounded-lg border p-4"
                data-testid={`my-campaign-${campaign.id}`}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex-1">
                    <p className="font-medium">
                      {campaign.advertiserName} · {campaign.placeName ?? 'Unnamed place'}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {String(campaign.startsAt)} to {String(campaign.endsAt)} (UTC)
                    </p>
                  </div>
                  <Badge variant="secondary">{campaign.effectiveStatus.replace(/_/g, ' ')}</Badge>
                  <Badge variant="outline">creative: {campaign.creativeStatus}</Badge>
                </div>
                {campaign.creativeRejectionReason ? (
                  <p className="text-sm text-amber-700">
                    Creative rejected: {campaign.creativeRejectionReason}
                  </p>
                ) : null}
                {campaign.invoice ? (
                  <p className="text-sm">
                    Invoice {campaign.invoice.invoiceNumber} ·{' '}
                    {money(campaign.invoice.amountDue, campaign.invoice.currency)} · status{' '}
                    {campaign.invoice.status}
                  </p>
                ) : campaign.quoteAmountCents ? (
                  <p className="text-sm">
                    Quote {money(campaign.quoteAmountCents, campaign.quoteCurrency)}. An invoice
                    will follow.
                  </p>
                ) : null}
                <PaymentPanel campaign={campaign} />
              </li>
            ))}
          </ul>
        )}
      </main>
      <Footer />
    </div>
  );
}
