import { useState } from 'react';
import { toast } from 'sonner';
import { trpc, type RouterOutputs } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fileToBase64 } from '@/lib/fileBase64';
import { formatRand } from './advertisingUtils';

export type PayableAdvert = Pick<
  RouterOutputs['locationBillboard']['mine']['listCampaigns'][number],
  'id' | 'invoice' | 'proofPending'
>;

function money(minor: number, currency: string) {
  return currency === 'ZAR' ? formatRand(minor) : `${currency} ${(minor / 100).toFixed(2)}`;
}

const PAYABLE = ['issued', 'submitted', 'partially_paid', 'overdue'];

/** Bank details, payment reference and the proof upload form (moved from BillboardCampaignsPage). */
export type BankDetails = RouterOutputs['locationBillboard']['mine']['getCampaign']['bankDetails'];

export function PaymentPanel({
  campaign,
  bank: suppliedBank,
  onSubmitted,
}: {
  campaign: PayableAdvert;
  /** Called after a proof is accepted, so a caller holding static data can show "received". */
  onSubmitted?: () => void;
  /** Bank details already loaded by the caller (book result, advert detail). */
  bank?: BankDetails;
}) {
  const invoice = campaign.invoice;
  const utils = trpc.useUtils();
  const details = trpc.locationBillboard.mine.getCampaign.useQuery(
    { campaignId: campaign.id },
    { enabled: Boolean(invoice) && !suppliedBank, retry: false },
  );
  const submit = trpc.locationBillboard.mine.submitPaymentProof.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.locationBillboard.mine.invalidate(),
        utils.locationBillboard.workspace.invalidate(),
      ]);
      toast.success('Proof submitted. Finance will review it.');
      onSubmitted?.();
    },
    onError: error => toast.error(error.message),
  });
  const [file, setFile] = useState<File | null>(null);
  const [bankReference, setBankReference] = useState('');
  const [payerName, setPayerName] = useState('');
  if (!invoice) return null;

  const bank = suppliedBank ?? details.data?.bankDetails;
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
