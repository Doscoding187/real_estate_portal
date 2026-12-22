import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { ShieldCheck, ShieldQuestion, ShieldX, CreditCard } from 'lucide-react';
import { cn } from '@/lib/utils';
import { apiFetch } from '@/lib/api';
import { getAgentJourneyAction } from '@/lib/agentJourney';
import type { AgentOnboardingStatus } from '@/hooks/useAgentOnboardingStatus';

type StatusPayload = Pick<
  AgentOnboardingStatus,
  | 'packageSelected'
  | 'approvalStatus'
  | 'reviewState'
  | 'rejectionReason'
  | 'subscriptionStatus'
  | 'recommendedNextStep'
  | 'launchAccess'
  | 'commercial'
>;

type ApprovalTone = {
  label: string;
  detail: string;
  className: string;
  icon: typeof ShieldCheck;
};

const APPROVAL_TONES: Record<string, ApprovalTone> = {
  approved: {
    label: 'Profile approved',
    detail: 'Your professional profile is approved for Property Listify surfaces.',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    icon: ShieldCheck,
  },
  pending: {
    label: 'Profile setup in progress',
    detail:
      'Complete your professional details. Your profile stays private until an authorised reviewer approves it.',
    className: 'border-amber-200 bg-amber-50 text-amber-900',
    icon: ShieldQuestion,
  },
  rejected: {
    label: 'Profile needs attention',
    detail: 'Correct your details, then resubmit your profile for review.',
    className: 'border-rose-200 bg-rose-50 text-rose-900',
    icon: ShieldX,
  },
  suspended: {
    label: 'Profile suspended',
    detail: 'Your profile is suspended. Contact Property Listify support for next steps.',
    className: 'border-rose-200 bg-rose-50 text-rose-900',
    icon: ShieldX,
  },
};

export function AgentStatusStrip({
  agentLaunchAccessAvailable = false,
  currentStatus,
}: {
  agentLaunchAccessAvailable?: boolean;
  currentStatus?: StatusPayload;
}) {
  const [loaded, setStatus] = useState<StatusPayload | null>(null);

  useEffect(() => {
    if (currentStatus) return;
    let cancelled = false;
    apiFetch<StatusPayload>('/agent/onboarding-status')
      .then(result => {
        if (!cancelled) setStatus(result);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentStatus]);
  const status = currentStatus ?? loaded;

  if (!status) return null;

  const tone = { ...APPROVAL_TONES[status.approvalStatus] };
  if (status.approvalStatus === 'pending') {
    if (status.reviewState === 'submitted') {
      tone.label = 'Profile awaiting approval';
      tone.detail =
        'Your profile was submitted. We’ll notify you when a reviewer makes a decision.';
    } else if (status.reviewState === 'ready') {
      tone.label = 'Profile ready to submit';
      tone.detail = 'Open setup and select “Submit for review” to request approval.';
    }
  } else if (status.approvalStatus === 'rejected' && status.rejectionReason) {
    tone.detail = status.rejectionReason + ' ' + tone.detail;
  }
  const ToneIcon = tone.icon;
  const paidStates: Record<string, string> = {
    active: 'Launch Access unavailable',
    pending_payment: 'Invoice issued — payment outstanding',
    payment_under_review: 'Payment notice under review',
    expired: 'Launch Access expired',
    past_due: 'Launch Access payment overdue',
    cancelled: 'Launch Access cancelled',
    suspended: 'Launch Access suspended',
  };
  const commercialLabel =
    status.commercial?.ownerSource === 'agency_membership'
      ? 'Your agency manages Launch Access'
      : status.recommendedNextStep === 'await_agency_activation'
        ? 'Agency Launch Access pending'
        : status.launchAccess?.paid === true
          ? 'Launch Access active'
          : (paidStates[status.subscriptionStatus ?? ''] ??
            (!agentLaunchAccessAvailable
              ? 'Preparation-only onboarding'
              : status.packageSelected
                ? 'Commercial term in progress'
                : 'Launch Access not started'));
  const journeyAction = getAgentJourneyAction(status, { agentLaunchAccessAvailable });
  const showJourneyAction = [
    'select_package',
    'complete_payment',
    'renew_launch_access',
    'contact_support',
    'await_agency_activation',
  ].includes(status.recommendedNextStep || 'select_package');

  return (
    <div
      data-testid="agent-status-strip"
      className={cn(
        'flex flex-col gap-2 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between',
        tone.className,
      )}
    >
      <div className="flex items-start gap-2">
        <ToneIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <span className="font-semibold">{tone.label}.</span> {tone.detail}
        </p>
      </div>
      <div className="flex items-center gap-2 whitespace-nowrap">
        <CreditCard className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="font-medium">{commercialLabel}</span>
        {showJourneyAction && (
          <Link
            href={journeyAction.href}
            className="rounded-full border border-current px-3 py-1 text-xs font-semibold hover:bg-white/60"
          >
            {journeyAction.label}
          </Link>
        )}
      </div>
    </div>
  );
}
