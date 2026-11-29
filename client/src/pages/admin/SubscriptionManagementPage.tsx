// @ts-nocheck
import React, { useState } from 'react';
import { useLocation } from 'wouter';
import { trpc } from '@/lib/trpc';
import { GlassCard } from '@/components/ui/glass-card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CreditCard,
  Search,
  Filter,
  Plus,
  MoreHorizontal,
  CheckCircle,
  XCircle,
  AlertCircle,
  FileText,
  Download,
  ExternalLink,
} from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import { toast } from 'sonner';
import { RecordPaymentByReferenceCard } from '@/components/admin/RecordPaymentByReferenceCard';
import {
  ApprovedPaymentsRefundCard,
  RevokeAccessButton,
} from '@/components/admin/LaunchAccessRevokeRefund';
import { useCommercialActivationAvailability } from '@/hooks/useCommercialProductAvailability';

function formatDate(value: string | null | undefined) {
  if (!value) return 'Not supplied';
  const date = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z');
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('en-ZA', {
        dateStyle: 'medium',
        timeZone: 'Africa/Johannesburg',
      }).format(date)
    : 'Not supplied';
}

/** Rand text (e.g. "499.99") to integer cents; 0 when empty, non-positive or malformed. */
export function randToCents(value: string): number {
  const text = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return 0;
  const cents = Math.round(Number(text) * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : 0;
}

export default function SubscriptionManagementPage({
  initialTab = 'subscriptions',
}: { initialTab?: string } = {}) {
  const utils = trpc.useUtils();
  const commercialAvailability = useCommercialActivationAvailability();
  const [activeTab, setActiveTab] = useState(initialTab);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [reviewPayment, setReviewPayment] = useState<{
    id: number;
    decision: 'approve' | 'duplicate' | 'reject' | 'unmatched';
    commercialProductKey: string | null;
  } | null>(null);
  const [verifiedRand, setVerifiedRand] = useState('');
  const [financeNote, setFinanceNote] = useState('');
  const [bankPaymentReference, setBankPaymentReference] = useState('');
  const [overpaymentReconciled, setOverpaymentReconciled] = useState(false);

  // Queries
  const {
    data: subscriptionsData,
    isLoading: isLoadingSubs,
    refetch: refetchSubs,
  } = trpc.billing.admin.subscriptions.useQuery(
    {
      offset: (page - 1) * 10,
      limit: 10,
      status: statusFilter === 'all' ? undefined : (statusFilter as any),
    },
    {
      enabled: activeTab === 'subscriptions',
    },
  );

  const { data: plansData, isLoading: isLoadingPlans } = trpc.billing.admin.plans.useQuery(
    undefined,
    {
      enabled: activeTab === 'plans',
    },
  );

  const {
    data: proofsData,
    isLoading: isLoadingProofs,
    isError: isProofsError,
    refetch: refetchProofs,
  } = trpc.billing.admin.financeQueue.useQuery(
    {
      offset: (page - 1) * 10,
      limit: 10,
      status: 'under_review',
    },
    {
      enabled: activeTab === 'verification',
    },
  );

  // Mutations
  const verifyPaymentMutation = trpc.billing.admin.reviewManualPayment.useMutation({
    onSuccess: () => {
      toast.success('Finance review recorded');
      setReviewPayment(null);
      refetchProofs();
      void utils.admin.getAdminActionItems.invalidate();
      void utils.admin.getLaunchDashboardStats.invalidate();
      void utils.admin.getDailyInbox.invalidate();
      void utils.billing.admin.subscriptions.invalidate();
    },
    onError: error => {
      toast.error(`Verification failed: ${error.message}`);
    },
  });

  const canReviewPayment = (commercialProductKey: unknown) =>
    commercialAvailability.isProductAvailable(commercialProductKey);

  const handleVerifyPayment = (
    paymentId: number,
    status: 'verified' | 'rejected',
    commercialProductKey: string | null,
  ) => {
    if (!canReviewPayment(commercialProductKey)) {
      toast.info(commercialAvailability.unavailableMessage);
      return;
    }
    if (status === 'verified') {
      setReviewPayment({ id: paymentId, decision: 'approve', commercialProductKey });
      setVerifiedRand('');
      setFinanceNote('');
      setBankPaymentReference('');
      setOverpaymentReconciled(false);
      return;
    }
    setReviewPayment({ id: paymentId, decision: 'reject', commercialProductKey });
    setFinanceNote('');
  };

  const handleRequestCorrection = (paymentId: number, commercialProductKey: string | null) => {
    if (!canReviewPayment(commercialProductKey)) {
      toast.info(commercialAvailability.unavailableMessage);
      return;
    }
    verifyPaymentMutation.mutate({
      paymentId,
      decision: 'request_correction',
      note: 'Finance requested corrected payment details.',
    });
  };

  const handleDuplicatePayment = (paymentId: number, commercialProductKey: string | null) => {
    if (!canReviewPayment(commercialProductKey)) {
      toast.info(commercialAvailability.unavailableMessage);
      return;
    }
    setReviewPayment({ id: paymentId, decision: 'duplicate', commercialProductKey });
    setFinanceNote('');
  };

  const handleViewProof = async (documentId?: number | null) => {
    if (!documentId) {
      toast.error('No proof document attached');
      return;
    }
    try {
      const doc = await utils.billing.admin.proofDocument.fetch({ documentId });
      const byteCharacters = atob(doc.contentBase64);
      const byteNumbers = Array.from(byteCharacters).map(char => char.charCodeAt(0));
      const blob = new Blob([new Uint8Array(byteNumbers)], { type: doc.mimeType });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error: any) {
      toast.error(error?.message || 'Proof document could not be opened');
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'active':
      case 'verified':
        return (
          <Badge className="bg-green-500/10 text-green-600 hover:bg-green-500/20 border-green-200">
            Active
          </Badge>
        );
      case 'trialing':
        return (
          <Badge className="bg-blue-500/10 text-blue-600 hover:bg-blue-500/20 border-blue-200">
            Trial
          </Badge>
        );
      case 'past_due':
        return (
          <Badge className="bg-orange-500/10 text-orange-600 hover:bg-orange-500/20 border-orange-200">
            Past Due
          </Badge>
        );
      case 'refunded':
        return (
          <Badge className="bg-red-500/10 text-red-600 hover:bg-red-500/20 border-red-200">
            Refunded
          </Badge>
        );
      case 'cancelled':
        return (
          <Badge className="bg-red-500/10 text-red-600 hover:bg-red-500/20 border-red-200">
            Access ended
          </Badge>
        );
      case 'canceled':
      case 'rejected':
        return (
          <Badge className="bg-red-500/10 text-red-600 hover:bg-red-500/20 border-red-200">
            Canceled
          </Badge>
        );
      case 'pending':
        return (
          <Badge className="bg-yellow-500/10 text-yellow-600 hover:bg-yellow-500/20 border-yellow-200">
            Pending
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const subscriptions = Array.isArray(subscriptionsData)
    ? subscriptionsData
    : subscriptionsData?.subscriptions || [];
  const plans = (Array.isArray(plansData) ? plansData : plansData?.plans || []).map(plan => ({
    ...plan, features: JSON.parse(plan.features || '[]'),
  }));
  const financeRows = proofsData?.payments || [];

  return (
    <div className="space-y-6 p-6 pb-20">
      {commercialAvailability.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <span>{commercialAvailability.unavailableMessage}</span>
          <Button variant="outline" onClick={() => void commercialAvailability.refetch()}>
            Retry availability check
          </Button>
        </div>
      ) : null}
      <Dialog open={reviewPayment !== null} onOpenChange={open => !open && setReviewPayment(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {reviewPayment?.decision === 'duplicate'
                ? 'Record duplicate payment proof'
                : reviewPayment?.decision === 'approve'
                  ? 'Reconcile received EFT funds'
                  : 'Record payment review decision'}
            </DialogTitle>
            <DialogDescription>
              {reviewPayment?.decision === 'duplicate'
                ? 'Do not approve or extend access. Record the manual treatment for this duplicate proof.'
                : 'Match actual bank receipt to the invoice amount, reference, payer and payment date. A customer notice or uploaded proof is not bank verification.'}
            </DialogDescription>
          </DialogHeader>
          {reviewPayment?.decision === 'approve' ? (
            <label>
              Verified amount received (R)
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={verifiedRand}
                onChange={event => setVerifiedRand(event.target.value)}
              />
            </label>
          ) : null}
          {reviewPayment?.decision === 'approve' ? (
            <label>
              Reference shown on the received bank transaction
              <Input
                value={bankPaymentReference}
                maxLength={120}
                onChange={event => setBankPaymentReference(event.target.value)}
              />
            </label>
          ) : null}
          <label>
            {reviewPayment?.decision === 'duplicate'
              ? 'Manual treatment note'
              : 'Finance reconciliation note'}
            <Input
              value={financeNote}
              maxLength={2000}
              onChange={event => setFinanceNote(event.target.value)}
            />
          </label>
          {reviewPayment?.decision === 'approve' ? (
            <label>
              <input
                type="checkbox"
                checked={overpaymentReconciled}
                onChange={event => setOverpaymentReconciled(event.target.checked)}
              />
              I have reconciled any excess and recorded its manual treatment in the note.
            </label>
          ) : null}
          <DialogFooter>
            <Button
              disabled={
                !canReviewPayment(reviewPayment?.commercialProductKey) ||
                verifyPaymentMutation.isPending ||
                (reviewPayment?.decision === 'approve' &&
                  (randToCents(verifiedRand) <= 0 ||
                    !bankPaymentReference.trim())) ||
                !financeNote.trim()
              }
              onClick={() =>
                verifyPaymentMutation.mutate({
                  paymentId: reviewPayment!.id,
                  decision: reviewPayment!.decision,
                  ...(reviewPayment?.decision === 'approve'
                    ? {
                        verifiedAmount: randToCents(verifiedRand),
                        bankPaymentReference: bankPaymentReference.trim() || undefined,
                        overpaymentReconciled,
                      }
                    : {}),
                  note: financeNote.trim(),
                })
              }
            >
              {reviewPayment?.decision === 'duplicate'
                ? 'Record duplicate proof'
                : reviewPayment?.decision === 'approve'
                  ? 'Confirm finance approval'
                  : 'Record review decision'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Finance</h1>
          <p className="text-sm text-slate-600 mt-1">
            Verify EFT payment proofs, then manage subscriptions and plans.
          </p>
        </div>
        <div className="flex gap-2">
          <Button className="bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-600/20">
            <Plus className="w-4 h-4 mr-2" />
            Create Plan
          </Button>
        </div>
      </div>

      <Tabs
        defaultValue="subscriptions"
        value={activeTab}
        onValueChange={setActiveTab}
        className="w-full"
      >
        <TabsList className="bg-white/50 backdrop-blur-sm border border-white/40 p-1 rounded-xl mb-6">
          <TabsTrigger
            value="subscriptions"
            className="rounded-lg data-[state=active]:bg-white data-[state=active]:shadow-sm"
          >
            Subscriptions
          </TabsTrigger>
          <TabsTrigger
            value="plans"
            className="rounded-lg data-[state=active]:bg-white data-[state=active]:shadow-sm"
          >
            Plans
          </TabsTrigger>
          <TabsTrigger
            value="verification"
            className="rounded-lg data-[state=active]:bg-white data-[state=active]:shadow-sm"
          >
            Payment Verification
            {proofsData?.pagination?.totalPending ? (
              <span className="ml-2 bg-red-100 text-red-600 text-xs px-1.5 py-0.5 rounded-full font-medium">
                {proofsData.pagination.totalPending}
              </span>
            ) : null}
          </TabsTrigger>
        </TabsList>

        {/* SUBSCRIPTIONS TAB */}
        <TabsContent value="subscriptions" className="space-y-6">
          <GlassCard className="p-6">
            <div className="flex flex-col md:flex-row gap-4 mb-6 justify-between">
              <div className="relative w-full md:w-96">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Search subscriptions..."
                  className="pl-10 bg-white/50 border-slate-200"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="w-[180px] bg-white/50 border-slate-200">
                    <div className="flex items-center gap-2">
                      <Filter className="w-4 h-4 text-slate-500" />
                      <SelectValue placeholder="Filter by status" />
                    </div>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="pending_payment">Awaiting payment</SelectItem>
                    <SelectItem value="payment_under_review">Payment under review</SelectItem>
                    <SelectItem value="expired">Expired</SelectItem>
                    <SelectItem value="past_due">Past Due</SelectItem>
                    <SelectItem value="cancelled">Cancelled</SelectItem>
                  </SelectContent>
                </Select>
                <Button variant="outline" className="bg-white/50 border-slate-200">
                  <Download className="w-4 h-4 mr-2" />
                  Export
                </Button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 overflow-hidden bg-white/50">
              <Table>
                <TableHeader className="bg-slate-50/50">
                  <TableRow>
                    <TableHead>Account</TableHead>
                    <TableHead>Plan</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Term</TableHead>
                    <TableHead>Access ends</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoadingSubs ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-slate-500">
                        Loading subscriptions...
                      </TableCell>
                    </TableRow>
                  ) : subscriptions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-slate-500">
                        No subscriptions found matching your filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    subscriptions.map(sub => (
                      <TableRow key={sub.id} className="hover:bg-slate-50/50 transition-colors">
                        <TableCell className="font-medium">
                          <div className="flex flex-col">
                            <span>{sub.owner?.name || 'Unknown account'}</span>
                            <span className="text-xs text-slate-500">{sub.owner?.email}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="bg-slate-100 font-normal">
                            {sub.plan?.displayName || 'Unknown Plan'}
                          </Badge>
                        </TableCell>
                        <TableCell>{getStatusBadge(sub.status)}</TableCell>
                        <TableCell className="capitalize">
                          {sub.plan?.metadata?.commercial_term_kind === 'paid_launch_access' ? '90 days · once-off' : sub.plan?.interval}
                        </TableCell>
                        <TableCell>
                          {sub.currentPeriodEnd
                            ? new Date(sub.currentPeriodEnd).toLocaleDateString()
                            : '-'}
                        </TableCell>
                        <TableCell>
                          {sub.plan?.price ? formatCurrency(Number(sub.plan.price) / 100) : '-'}
                        </TableCell>
                        <TableCell className="text-right">
                          <RevokeAccessButton
                            subscription={{
                              id: sub.id,
                              status: sub.status,
                              ownerName: sub.owner?.name,
                              planName: sub.plan?.displayName,
                            }}
                            onDone={() => refetchSubs()}
                          />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </GlassCard>
        </TabsContent>

        {/* PLANS TAB */}
        <TabsContent value="plans" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {isLoadingPlans ? (
              <div className="col-span-3 text-center py-12 text-slate-500">Loading plans...</div>
            ) : (
              plans.map(plan => (
                <GlassCard
                  key={plan.id}
                  className="p-6 relative overflow-hidden group hover:shadow-xl transition-all duration-300"
                >
                  {plan.isPopular && (
                    <div className="absolute top-0 right-0 bg-blue-600 text-white text-xs px-3 py-1 rounded-bl-xl font-medium">
                      Most Popular
                    </div>
                  )}
                  <div className="mb-4">
                    <h3 className="text-xl font-bold text-slate-900">{plan.displayName}</h3>
                    <p className="text-slate-500 text-sm mt-1">{plan.description}</p>
                  </div>
                  <div className="mb-6">
                    <span className="text-3xl font-bold text-slate-900">
                      {formatCurrency(Number(plan.price) / 100)}
                    </span>
                    <span className="text-slate-500">{plan.metadata?.commercial_term_kind === 'paid_launch_access' ? ' once-off · 90 days' : `/${plan.interval}`}</span>
                  </div>
                  <div className="space-y-3 mb-8">
                    {plan.features.slice(0, 5).map((feature: string, i: number) => (
                      <div key={i} className="flex items-start gap-2 text-sm text-slate-600">
                        <CheckCircle className="w-4 h-4 text-green-500 mt-0.5 shrink-0" />
                        <span>{feature}</span>
                      </div>
                    ))}
                    {plan.features.length > 5 && (
                      <div className="text-xs text-slate-400 pl-6">
                        + {plan.features.length - 5} more features
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" className="w-full border-slate-200">
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-red-500 hover:text-red-600 hover:bg-red-50"
                    >
                      <XCircle className="w-4 h-4" />
                    </Button>
                  </div>
                </GlassCard>
              ))
            )}

            {/* Add New Plan Card */}
            <button className="flex flex-col items-center justify-center p-6 rounded-[2rem] border-2 border-dashed border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 transition-all group h-full min-h-[300px]">
              <div className="w-12 h-12 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                <Plus className="w-6 h-6" />
              </div>
              <h3 className="font-semibold text-slate-900">Create New Plan</h3>
              <p className="text-slate-500 text-sm text-center mt-1">Add a new subscription tier</p>
            </button>
          </div>
        </TabsContent>

        {/* VERIFICATION TAB */}
        <TabsContent value="verification" className="space-y-6">
          <RecordPaymentByReferenceCard onRecorded={() => refetchProofs()} />
          <ApprovedPaymentsRefundCard />
          <GlassCard className="p-6">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">Pending Verifications</h3>
                <p className="text-slate-500 text-sm">Review and approve manual EFT payments.</p>
              </div>
              <Button variant="outline" onClick={() => refetchProofs()}>
                Refresh
              </Button>
            </div>

            <div className="rounded-xl border border-slate-200 overflow-hidden bg-white/50">
              <Table>
                <TableHeader className="bg-slate-50/50">
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Company / Account</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>Proof</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoadingProofs ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-slate-500">
                        Loading payment proofs...
                      </TableCell>
                    </TableRow>
                  ) : isProofsError ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8" role="alert">
                        <span className="text-red-800 mr-3">Could not load payment proofs.</span>
                        <Button variant="outline" onClick={() => refetchProofs()}>
                          Retry
                        </Button>
                      </TableCell>
                    </TableRow>
                  ) : financeRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-12">
                        <div className="flex flex-col items-center justify-center">
                          <CheckCircle className="w-12 h-12 text-green-500 mb-3 opacity-20" />
                          <p className="text-slate-900 font-medium">All caught up!</p>
                          <p className="text-slate-500 text-sm">No pending payments to verify.</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    financeRows.map(row => {
                      const paymentReviewAvailable = canReviewPayment(row.commercialProductKey);

                      return (
                        <TableRow
                          key={row.payment.id}
                          className="hover:bg-slate-50/50 transition-colors"
                        >
                          <TableCell>
                            {new Date(row.payment.createdAt).toLocaleDateString()}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col">
                              <span className="font-medium">
                                {row.agentUser?.name ||
                                  row.agentUser?.email ||
                                  row.agency?.name ||
                                  row.developerOrganisation?.name ||
                                  row.billboardAdvertiser?.businessName ||
                                  'Unknown account'}
                              </span>
                              <span className="text-xs text-slate-500">
                                {row.agentUser?.email ||
                                  row.agency?.email ||
                                  row.developerOrganisation?.email ||
                                  ''}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="font-medium">
                            {formatCurrency(row.payment.amount / 100)}
                            <p className="text-xs text-slate-500">
                              Invoice {formatCurrency(row.invoice.amountDue / 100)} · Balance{' '}
                              {formatCurrency(
                                Math.max(0, row.invoice.amountDue - row.invoice.amountPaid) / 100,
                              )}
                            </p>
                            <p className="text-xs text-slate-500">
                              Submitted {formatDate(row.payment.createdAt)} · Payment date{' '}
                              {formatDate(row.payment.paymentDate)}
                            </p>
                            <p className="text-xs text-slate-500">
                              Payer: {row.payment.payerName || 'Not supplied'}
                            </p>
                            <details className="text-xs">
                              <summary>Notice history</summary>
                              {(row.noticeHistory || []).map((item: any) => (
                                <p key={item.id}>
                                  {formatDate(item.submittedAt)} ·{' '}
                                  {item.payerName || 'Not supplied'} · {item.state}
                                </p>
                              ))}
                            </details>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-1">
                              <Badge variant="outline" className="w-fit font-mono text-xs">
                                {row.payment.paymentReference}
                              </Badge>
                              <span className="text-xs text-slate-500">
                                {row.invoice.invoiceNumber}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell>
                            {row.documentId ? (
                              <button
                                type="button"
                                onClick={() => handleViewProof(row.documentId)}
                                className="flex items-center text-blue-600 hover:underline text-sm"
                              >
                                <FileText className="w-3 h-3 mr-1" />
                                View Proof
                              </button>
                            ) : (
                              <span className="text-slate-400 text-sm">No file</span>
                            )}
                          </TableCell>
                          <TableCell>{getStatusBadge(row.payment.state)}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex flex-wrap justify-end gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!paymentReviewAvailable}
                                className="text-green-600 hover:bg-green-50 border-green-200"
                                onClick={() =>
                                  handleVerifyPayment(
                                    row.payment.id,
                                    'verified',
                                    row.commercialProductKey,
                                  )
                                }
                              >
                                <CheckCircle className="w-4 h-4 mr-1" />
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!paymentReviewAvailable}
                                onClick={() => {
                                  setFinanceNote('');
                                  setReviewPayment({
                                    id: row.payment.id,
                                    decision: 'unmatched',
                                    commercialProductKey: row.commercialProductKey,
                                  });
                                }}
                              >
                                Unmatched
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!paymentReviewAvailable}
                                className="text-amber-600 hover:bg-amber-50 border-amber-200"
                                onClick={() =>
                                  handleRequestCorrection(row.payment.id, row.commercialProductKey)
                                }
                              >
                                Correction
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!paymentReviewAvailable}
                                className="text-slate-600 hover:bg-slate-50 border-slate-200"
                                onClick={() =>
                                  handleDuplicatePayment(row.payment.id, row.commercialProductKey)
                                }
                              >
                                Duplicate
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!paymentReviewAvailable}
                                className="text-red-600 hover:bg-red-50 border-red-200"
                                onClick={() =>
                                  handleVerifyPayment(
                                    row.payment.id,
                                    'rejected',
                                    row.commercialProductKey,
                                  )
                                }
                              >
                                <XCircle className="w-4 h-4" />
                              </Button>
                            </div>
                            {!paymentReviewAvailable ? (
                              <p className="mt-2 text-xs text-amber-700">
                                Finance action is unavailable for this payment&apos;s commercial
                                product.
                              </p>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </GlassCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}
