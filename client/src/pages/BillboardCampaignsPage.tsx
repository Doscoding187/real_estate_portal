import { Redirect } from 'wouter';
import { useAuth } from '@/_core/hooks/useAuth';
import { trpc } from '@/lib/trpc';
import { Badge } from '@/components/ui/badge';
import { ListingNavbar } from '@/components/ListingNavbar';
import { Footer } from '@/components/Footer';
import { PaymentPanel } from '@/features/advertising/PaymentPanel';
import { OWNER_BASE_PATH, formatRand } from '@/features/advertising/advertisingUtils';

function money(minor: number, currency: string) {
  return currency === 'ZAR' ? formatRand(minor) : `${currency} ${(minor / 100).toFixed(2)}`;
}

/**
 * Advertisers who are agents, agencies or developers now manage adverts in their
 * own workspace: this page redirects them to the first Advertising page they hold.
 * It remains for any other advertiser with operator-created campaigns.
 */
export default function BillboardCampaignsPage() {
  const { isAuthenticated, loading } = useAuth();
  const context = trpc.locationBillboard.workspace.context.useQuery(undefined, {
    enabled: isAuthenticated,
    retry: false,
  });
  const campaigns = trpc.locationBillboard.mine.listCampaigns.useQuery(undefined, {
    enabled: isAuthenticated,
    retry: false,
  });

  const first = context.data?.contexts[0];
  if (first) return <Redirect to={OWNER_BASE_PATH[first.kind]} />;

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
