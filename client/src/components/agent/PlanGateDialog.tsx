import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/_core/hooks/useAuth';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { usePaymentNoticeRequest } from '@/components/billing/EftPaymentNoticeForm';
import { PaidCommitmentDisclosure } from '@/components/commercial/PaidCommitmentDisclosure';
import { toastPaidError } from '@/components/commercial/PaidIntakeNotice';
import {
  AccessStepper,
  AgentAccessPanel,
  getPayerDisplayName,
  getAccessStep,
  getRejectionMessage,
  localDateIso,
} from '@/components/agent/AgentAccessPanel';
import { useCommercialCatalog } from '@/hooks/useCommercialCatalog';
import { useCommercialProductAvailability } from '@/hooks/useCommercialProductAvailability';
import { usePaidLegalAcceptance } from '@/hooks/usePaidLegalAcceptance';
import { useAgentLaunchInvoiceRequest } from '@/hooks/useAgentLaunchInvoiceRequest';
import {
  getCommercialPresentationLimits,
  getCommercialPricePresentation,
  formatCommercialLimitLabel,
  formatCommercialLimitValue,
} from '@/lib/commercialCatalog';
import { trpc } from '@/lib/trpc';
import type { AgentJourneyAction } from '@/lib/agentJourney';
import type { AgentInvoice } from '@/hooks/useAgentLaunchInvoiceRequest';
import type { AgentPendingLaunchAccessOrder } from '@shared/agentJourney';
import {
  PAID_INTAKE_CLOSED_MESSAGE,
  PAID_WAITLIST_LABEL,
  PAID_WAITLIST_MAILTO,
} from '@shared/paidIntakeCopy';

function PaidPlansOpenSoon() {
  return (
    <div role="status" className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
      <p className="font-semibold text-slate-900">Paid plans open soon</p>
      <p className="mt-1 text-slate-600">
        {PAID_INTAKE_CLOSED_MESSAGE.replace(/^Paid plans open soon\.\s*/, '')}{' '}
        <a href={PAID_WAITLIST_MAILTO} className="font-medium underline">
          {PAID_WAITLIST_LABEL}
        </a>
      </p>
    </div>
  );
}

/**
 * Minimal invoice view of a payment finance is already reviewing, built from
 * the server onboarding status so the dialog opens on "Finance review" before
 * (and even without) the billing workspace query.
 */
function pendingOrderInvoice(order: AgentPendingLaunchAccessOrder): AgentInvoice {
  return {
    id: order.invoiceId,
    status: 'submitted',
    paymentReference: order.reference,
    amountDue: order.amountMinor,
    currency: order.currency,
  } as unknown as AgentInvoice;
}

function PlanGateContent({
  blockedReason,
  reviewAction,
  workspaceEnabled,
  pendingOrder,
}: {
  blockedReason: string | null;
  reviewAction?: AgentJourneyAction | null;
  workspaceEnabled: boolean;
  pendingOrder: AgentPendingLaunchAccessOrder | null;
}) {
  const availability = useCommercialProductAvailability('agent_launch_access');
  const catalog = useCommercialCatalog('agent');
  const launchProduct = useMemo(() => {
    const products = (catalog.data?.products || []).filter(
      product => product.audience === 'agent' && product.term.kind === 'paid_launch_access',
    );
    return products.find(product => product.productKey === 'agent_launch_access') ?? products[0];
  }, [catalog.data?.products]);
  const purchasable =
    availability.isAvailable && !availability.salesPaused && Boolean(launchProduct);

  const workspaceQuery = trpc.billing.agentWorkspace.useQuery(undefined, {
    // An existing payment reference must stay visible even when sales are paused
    // or the journey is blocked; only agency-managed access skips the workspace.
    enabled: workspaceEnabled,
    retry: false,
    staleTime: 0,
    refetchOnMount: true,
  });
  const submitNotice = trpc.billing.submitLaunchAccessPaymentNotice.useMutation();
  const { paymentNoticeRequest, resetPaymentNoticeRequest } = usePaymentNoticeRequest();
  const { user, loading: authLoading } = useAuth();

  const legal = usePaidLegalAcceptance(
    purchasable && launchProduct ? JSON.stringify(launchProduct) : null,
    launchProduct?.source?.planId && launchProduct.pricing.basePrice
      ? {
          planId: launchProduct.source.planId,
          amountDue: launchProduct.pricing.basePrice.amountMinor,
          currency: launchProduct.pricing.basePrice.currency,
        }
      : undefined,
  );
  const { requestInvoice, isRequestingInvoice, invoiceResponse, setInvoiceResponse } =
    useAgentLaunchInvoiceRequest({
      planId: launchProduct?.source?.planId,
      legalChoice: legal.choice,
      salesPaused: availability.salesPaused,
      reloadLegal: legal.reload,
      refetchCatalog: catalog.refetch,
      refetchWorkspace: workspaceQuery.refetch,
    });

  const activeInvoice =
    invoiceResponse?.invoice ??
    workspaceQuery.data?.activeInvoice ??
    (pendingOrder ? pendingOrderInvoice(pendingOrder) : null);
  const bankDetails = invoiceResponse?.bankDetails ?? workspaceQuery.data?.bankDetails;

  const rejectionMessage = getRejectionMessage(activeInvoice?.id, workspaceQuery.data?.payments);

  const submittingRef = useRef(false);
  const handleNoticeSubmit = async () => {
    if (!activeInvoice || submittingRef.current) return;
    submittingRef.current = true;
    try {
      await submitNotice.mutateAsync(
        paymentNoticeRequest({
          invoiceId: activeInvoice.id,
          paymentDate: localDateIso(),
          payerName: getPayerDisplayName(user),
        }),
      );
      resetPaymentNoticeRequest();
      await workspaceQuery.refetch();
      setInvoiceResponse(null);
      toast.success('Payment notification submitted. Bank verification is pending.');
    } catch (error) {
      toastPaidError(error, 'Payment notification could not be submitted.');
    } finally {
      submittingRef.current = false;
    }
  };

  const submitClosedReason =
    blockedReason ?? (purchasable ? null : 'Paid plans are not open for new payments right now.');

  // Back from step 2 returns to the plan step even though a reference already exists.
  const [viewingPlan, setViewingPlan] = useState(false);
  const accessStep = activeInvoice
    ? getAccessStep(activeInvoice.status, Boolean(rejectionMessage))
    : 1;
  const showPanel = Boolean(activeInvoice) && accessStep !== 1 && !viewingPlan;
  const viewKey = showPanel ? String(accessStep) : 'plan';

  const containerRef = useRef<HTMLDivElement>(null);
  const previousViewKey = useRef(viewKey);
  useEffect(() => {
    if (previousViewKey.current === viewKey) return;
    previousViewKey.current = viewKey;
    containerRef.current?.querySelector<HTMLElement>('[data-step-heading]')?.focus();
  }, [viewKey]);

  const handleNext = async () => {
    setViewingPlan(false);
    if (activeInvoice && accessStep !== 1) return;
    if (reviewAction || blockedReason) return;
    await requestInvoice();
  };

  const availabilityKnown = !(
    availability.isLoading ||
    (availability.isAvailable && catalog.isLoading)
  );
  const openPath = availabilityKnown && purchasable && !blockedReason && !reviewAction;

  const renderBody = () => {
    if (activeInvoice && showPanel) {
      return (
        <AgentAccessPanel
          layout="sheet"
          invoice={activeInvoice}
          bankDetails={bankDetails}
          rejectionMessage={rejectionMessage}
          onSubmit={() => void handleNoticeSubmit()}
          isSubmitting={submitNotice.isPending}
          submitDisabledReason={submitClosedReason}
          onBack={accessStep === 2 && openPath ? () => setViewingPlan(true) : undefined}
        />
      );
    }

    if (reviewAction) {
      return (
        <div role="status" className="space-y-3 px-6 pb-6">
          <h3 className="font-semibold">{reviewAction.title}</h3>
          <p>{reviewAction.description}</p>
          <a className="underline" href={reviewAction.href}>{reviewAction.label}</a>
        </div>
      );
    }

    if (availability.isLoading || (availability.isAvailable && catalog.isLoading)) {
      return <p className="px-4 text-sm text-slate-500 sm:px-6">Loading plan details...</p>;
    }

    if (!purchasable || !launchProduct) {
      return (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4 sm:px-6">
          <AccessStepper current={1} />
          <PaidPlansOpenSoon />
        </div>
      );
    }

    return renderPlanStep(launchProduct);
  };

  const renderPlanStep = (product: NonNullable<typeof launchProduct>) => {
    const price = getCommercialPricePresentation(product);
    const limits = getCommercialPresentationLimits(product);
    const hasReference = Boolean(activeInvoice) && accessStep !== 1;

    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4 sm:px-6">
          <AccessStepper current={1} />
          <h3
            tabIndex={-1}
            data-step-heading
            className="text-base font-semibold text-slate-950 focus:outline-none"
          >
            Your plan
          </h3>
          <div className="rounded-lg border border-blue-200 bg-white p-4">
            <p className="text-base font-semibold text-slate-950">{product.displayName}</p>
            <p className="mt-1 font-mono text-3xl font-semibold text-slate-950">
              {price.label}
              {price.period ? (
                <span className="ml-1 text-sm font-semibold text-slate-500">
                  {price.period.trim()}
                </span>
              ) : null}
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {product.term.durationDays
                ? `Once-off, ${product.term.durationDays} days, ${
                    product.term.autoRenews ? 'renews automatically' : 'no auto-renewal'
                  }.`
                : 'Once-off, 90 days, no auto-renewal.'}
            </p>
            <ul className="mt-3 space-y-2">
              {product.benefits.map(benefit => (
                <li key={benefit} className="flex items-start gap-2 text-sm text-slate-700">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
                  {benefit}
                </li>
              ))}
              {limits.map(([key, value]) => (
                <li key={key} className="flex items-start gap-2 text-sm text-slate-700">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
                  {formatCommercialLimitLabel(key)}: {formatCommercialLimitValue(value)}
                </li>
              ))}
            </ul>
          </div>

          <div
            data-testid="plan-account"
            className="rounded-lg border border-slate-200 bg-slate-50 p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-slate-950">Your details</p>
              <a
                href="/agent/settings?tab=profile"
                className="text-sm font-medium underline underline-offset-2"
              >
                Edit in profile
              </a>
            </div>
            <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-xs text-slate-500">Name</dt>
                <dd className="break-words font-medium text-slate-900">
                  {authLoading ? 'Loading...' : user?.name || 'Not set'}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-slate-500">Email</dt>
                <dd className="break-all font-medium text-slate-900">
                  {authLoading ? 'Loading...' : user?.email || 'Not set'}
                </dd>
              </div>
            </dl>
          </div>

          {blockedReason ? (
            <p
              role="status"
              className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"
            >
              {blockedReason}
            </p>
          ) : null}
          <PaidCommitmentDisclosure legal={legal} />
        </div>
        <div className="flex shrink-0 gap-2 border-t bg-background px-4 py-3 sm:px-6">
          <Button
            type="button"
            className="flex-1"
            disabled={
              isRequestingInvoice || (!hasReference && (!legal.choice || Boolean(blockedReason)))
            }
            onClick={() => void handleNext()}
          >
            {isRequestingInvoice ? 'Preparing your payment reference...' : 'Next'}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <>
      <PlanGateHeader earlyAccess={openPath} />
      <div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
        {renderBody()}
      </div>
    </>
  );
}

/** "Early access" copy only on the open path; every closed or unknown state keeps the live header. */
function PlanGateHeader({ earlyAccess }: { earlyAccess: boolean }) {
  return (
    <DialogHeader className="shrink-0 px-4 pt-4 pr-12 pb-4 sm:px-6 sm:pt-6">
      <DialogTitle>{earlyAccess ? 'Early access' : 'Get access'}</DialogTitle>
      <DialogDescription>
        {earlyAccess
          ? "Agent Launch Access is open now. You're one of the first agents on Property Listify."
          : 'Your profile is open. A plan unlocks listings, publishing and enquiries.'}
      </DialogDescription>
    </DialogHeader>
  );
}

export function PlanGateDialog({
  open,
  onOpenChange,
  blockedReason = null,
  reviewAction,
  workspaceEnabled = true,
  pendingOrder = null,
}: {
  open: boolean;
  blockedReason?: string | null;
  reviewAction?: AgentJourneyAction | null;
  workspaceEnabled?: boolean;
  pendingOrder?: AgentPendingLaunchAccessOrder | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="early-access-dialog"
        className="top-0 left-0 flex h-dvh max-h-dvh w-full max-w-full translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none p-0 sm:top-[50%] sm:left-[50%] sm:h-auto sm:max-h-[90vh] sm:max-w-2xl sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-lg"
      >
        {open ? (
          <PlanGateContent
            blockedReason={blockedReason}
            reviewAction={reviewAction}
            workspaceEnabled={workspaceEnabled}
            pendingOrder={pendingOrder}
          />
        ) : (
          <PlanGateHeader earlyAccess={false} />
        )}
      </DialogContent>
    </Dialog>
  );
}
