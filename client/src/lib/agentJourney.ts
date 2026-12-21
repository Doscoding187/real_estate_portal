import type {
  AgentLaunchAccess,
  AgentReviewState,
  AgentRecommendedNextStep,
  AgentSubscriptionDisplayStatus,
} from '@shared/agentJourney';

export type AgentJourneyStatus = {
  recommendedNextStep: AgentRecommendedNextStep;
  subscriptionStatus: AgentSubscriptionDisplayStatus;
  onboardingComplete: boolean;
  profileCompletionScore: number;
};

export type AgentJourneyAction = {
  href: string;
  label: string;
  title: string;
  description: string;
  waiting?: boolean;
};

type AgentJourneyOptions = {
  agentLaunchAccessAvailable?: boolean;
};

function preparationAction(): AgentJourneyAction {
  return {
    href: '/agent/dashboard',
    label: 'Continue preparation',
    title: 'Prepare your Agent workspace',
    description:
      'Commercial activation is not available yet. Continue preparing your professional profile; publishing becomes available after approved commercial activation.',
  };
}

/**
 * A profile-completion lock must describe the runtime that is actually
 * available. Individual workspace pages supply their own feature-specific
 * title, while this message keeps the commercial boundary consistent.
 */
export function getAgentProfileCompletionDescription(options: AgentJourneyOptions = {}): string {
  const agentLaunchAccessAvailable = options.agentLaunchAccessAvailable ?? false;

  if (agentLaunchAccessAvailable) {
    return 'Finish your professional profile, then activate Launch Access for this workspace.';
  }

  return 'Finish your professional profile and continue preparing your private workspace. Commercial activation, publishing, and new marketplace enquiries remain unavailable until the approved activation path opens.';
}

/**
 * Every Agent surface uses this presentation of the server-decided journey
 * state. This prevents a finished profile from being sent back to setup by one
 * page while another page correctly asks for Launch Access.
 */
export function getAgentJourneyAction(
  status:
    | {
        recommendedNextStep?: AgentRecommendedNextStep;
        reviewState?: AgentReviewState;
        approvalStatus?: string;
      }
    | null
    | undefined,
  options: AgentJourneyOptions = {},
): AgentJourneyAction {
  const agentLaunchAccessAvailable = options.agentLaunchAccessAvailable ?? false;

  if (isAgentProfileJourneyStep(status)) {
    if (status?.approvalStatus === 'approved') {
      return {
        href: '/agent/setup',
        label: 'Complete profile',
        title: 'Complete your approved profile',
        description: 'Update your missing professional details. Your profile is already approved.',
      };
    }
    if (status?.approvalStatus === 'rejected') {
      return {
        href: '/agent/setup',
        label: 'Correct profile',
        title: 'Your profile needs corrections',
        description: 'Review the feedback, update your details and resubmit for approval.',
      };
    }
    if (status?.reviewState === 'ready') {
      return {
        href: '/agent/setup',
        label: 'Review and submit',
        title: 'Your profile is ready to submit',
        description:
          'Check your public profile address and select “Submit for review” to request approval.',
      };
    }
  }
  switch (status?.recommendedNextStep) {
    case 'verify_email':
      return {
        href: '/login',
        label: 'Verify email',
        title: 'Verify your email address',
        description:
          'Use the verification link sent to your inbox, then sign in to continue setting up your Agent workspace.',
      };
    case 'complete_profile_basics':
      return {
        href: '/agent/setup',
        label: 'Finish setup',
        title: 'Complete your professional profile',
        description:
          'Add the remaining core profile details so Property Listify can prepare your agent workspace.',
      };
    case 'publish_profile':
      return {
        href: '/agent/setup',
        label: 'Complete profile',
        title: 'Finish your public professional profile',
        description:
          'Finish the remaining details and submit your professional profile for review.',
      };
    case 'complete_payment':
      if (!agentLaunchAccessAvailable) return preparationAction();
      return {
        href: '/agent/select-package',
        label: 'Complete payment',
        title: 'Complete your Launch Access payment',
        description:
          'Your payment reference is ready. Pay by EFT and select “I’ve paid” to notify finance. No document is required.',
      };
    case 'await_payment_review':
      return {
        href: '/agent/dashboard',
        label: 'Return to dashboard',
        title: 'Your payment notice is under review',
        description:
          'We will notify you when Launch Access is active. Your professional profile remains available while verification is in progress.',
        waiting: true,
      };
    case 'await_agency_activation':
      return {
        href: '/agent/dashboard',
        label: 'Return to dashboard',
        title: 'Your agency manages Launch Access',
        description:
          'Your agency membership is confirmed. Continue working existing assigned enquiries while your agency completes commercial access; publishing and new marketplace enquiries remain paused.',
        waiting: true,
      };
    case 'await_profile_approval':
      return {
        href: '/agent/dashboard',
        label: 'View approval status',
        title: 'Your professional profile is under review',
        description:
          'We’ll notify you of the decision. Once approved, you can request an invoice. Only verified payment starts your 90 days.',
        waiting: true,
      };
    case 'renew_launch_access':
      if (!agentLaunchAccessAvailable) return preparationAction();
      return {
        href: '/agent/select-package',
        label: 'Renew Launch Access',
        title: 'Renew your Launch Access',
        description:
          'Your previous access period has ended. Renew Launch Access to resume publishing and receiving new marketplace enquiries. You can continue working enquiries already assigned to you.',
      };
    case 'contact_support':
      return {
        href: '/contact?area=agent&topic=account-access',
        label: 'Contact Property Listify',
        title: 'Your Launch Access needs support',
        description: 'Contact Property Listify so we can help restore your account access.',
      };
    case 'dashboard':
      return {
        href: '/agent/dashboard',
        label: 'Open dashboard',
        title: 'Your Agent workspace is ready',
        description: 'Continue with the work that matters most to your business today.',
      };
    case 'select_package':
    default:
      if (!agentLaunchAccessAvailable) return preparationAction();
      return {
        href: '/agent/select-package',
        label: 'Activate Launch Access',
        title: 'Activate your Agent workspace',
        description:
          'Your professional profile is ready. Choose Agent Launch Access to start publishing inventory and working enquiries.',
      };
  }
}

export type AgentDashboardJourneyPresentation = Omit<AgentJourneyAction, 'href' | 'label'> & {
  href: string | null;
  label: string | null;
};

/**
 * Dashboard surfaces describe the current state without offering a button back
 * to the dashboard itself. The dashboard-ready handoff belongs before entry;
 * on the dashboard, the page content is the workspace.
 */
export function getAgentDashboardJourneyPresentation(
  action: AgentJourneyAction,
): AgentDashboardJourneyPresentation {
  const isDashboardHandoff = action.href === '/agent/dashboard';
  const isReadyHandoff = action.title === 'Your Agent workspace is ready';

  return {
    ...action,
    href: action.waiting || isDashboardHandoff ? null : action.href,
    label: action.waiting || isDashboardHandoff ? null : action.label,
    title: isReadyHandoff ? 'Your business overview' : action.title,
    description: isReadyHandoff
      ? 'Review your listings, enquiries and appointments from this overview.'
      : action.description,
  };
}

export function isAgentProfileJourneyStep(
  status: { recommendedNextStep?: AgentRecommendedNextStep } | null | undefined,
) {
  return (
    status?.recommendedNextStep === 'complete_profile_basics' ||
    status?.recommendedNextStep === 'publish_profile'
  );
}

/**
 * The Agent workspace is browsable for every agent whose email is verified.
 * Only the profile is open before payment; every feature action is gated by
 * isAgentPlanEntitled.
 */
export function isAgentWorkspaceOpen(
  status: { recommendedNextStep?: AgentRecommendedNextStep } | null | undefined,
) {
  return Boolean(status) && status?.recommendedNextStep !== 'verify_email';
}

const PAID_SUBSCRIPTION_STATUSES = ['active', 'grace_period'];

/**
 * The ONE "paid" rule. Server fields already in the onboarding status payload:
 * `fullFeaturesUnlocked` (shared/agentJourney.ts deriveAgentJourneyAccessState:
 * approved agent with trial, active or grace_period) AND `subscriptionStatus`
 * active or grace_period. A trial also unlocks full features, so the
 * subscription status is what separates paid from trial. Fail closed.
 * Whether a paid agent may publish is a separate question: see getPublishBlock.
 */
export function isAgentPlanEntitled(
  status:
    | {
        fullFeaturesUnlocked?: boolean;
        subscriptionStatus?: string | null;
        launchAccess?: Pick<AgentLaunchAccess, 'paid'> | null;
      }
    | null
    | undefined,
) {
  // The server's launchAccess.paid is the single source of truth (canonical
  // Launch Access entitlement; independent of profile completion). The older
  // fullFeaturesUnlocked rule only applies to payloads without it.
  if (status?.launchAccess) return status.launchAccess.paid === true;
  return (
    Boolean(status?.fullFeaturesUnlocked) &&
    PAID_SUBSCRIPTION_STATUSES.includes(String(status?.subscriptionStatus))
  );
}

/** The Launch Access order finance is still reviewing, if any. */
export function getAgentPendingOrder(
  status:
    | { launchAccess?: Pick<AgentLaunchAccess, 'state' | 'pendingOrder'> | null }
    | null
    | undefined,
): { reference: string | null } | null {
  const launchAccess = status?.launchAccess;
  if (!launchAccess || launchAccess.state !== 'under_review') return null;
  return { reference: launchAccess.pendingOrder?.reference ?? null };
}

export function getAgentPaymentUnderReviewCopy(reference?: string | null): {
  title: string;
  description: string;
} {
  return {
    title: 'Payment under review',
    description: `Finance is checking your payment${reference ? ` (ref ${reference})` : ''}.`,
  };
}

type PublishStatus = {
  launchAccess?: Pick<AgentLaunchAccess, 'paid'> | null;
  approvalStatus?: string;
  fullFeaturesUnlocked?: boolean;
  subscriptionStatus?: string | null;
  recommendedNextStep?: AgentRecommendedNextStep;
  profileCompletionScore?: number;
  entitlements?: { canPublishListings?: boolean } | null;
};

/**
 * For a PAID agent who cannot publish yet: the reason (no payment panel).
 * Null when unpaid (that is the plan panel's job) or when publishing is allowed.
 */
export function getPublishBlock(
  status: PublishStatus | null | undefined,
): { title: string; description: string; label: string; href: string } | null {
  if (!status || !isAgentPlanEntitled(status) || status.entitlements?.canPublishListings) {
    return null;
  }
  // A paid agent is never asked to choose a plan. Account-state blockers come
  // first and name the specific reason: unverified email, rejected/suspended.
  const step = status.recommendedNextStep;
  if (step === 'verify_email' || step === 'contact_support') {
    return blockFromAction(getAgentJourneyAction(status));
  }
  if (status.approvalStatus === 'rejected' && isAgentProfileJourneyStep(status)) {
    return blockFromAction(getAgentJourneyAction(status));
  }
  if (status.approvalStatus === 'rejected' || status.approvalStatus === 'suspended') {
    return blockFromAction(getAgentJourneyAction({ recommendedNextStep: 'contact_support' }));
  }
  const score = Math.round(Number(status.profileCompletionScore ?? 0));
  if (score < 70) {
    return {
      title: `Complete your profile (${score}%) to publish`,
      description:
        'Your plan is active. Finish your professional profile to start publishing listings.',
      label: 'Complete profile',
      href: '/agent/setup',
    };
  }
  const action = getAgentJourneyAction(status);
  // Never surface plan-purchase copy to a paid agent.
  const planCopy =
    action.href === '/agent/select-package' ||
    step === 'select_package' ||
    step === 'complete_payment';
  return blockFromAction(
    planCopy ? getAgentJourneyAction({ recommendedNextStep: 'publish_profile' }) : action,
  );
}

function blockFromAction(action: AgentJourneyAction) {
  return {
    title: action.title,
    description: action.description,
    label: action.label,
    href: action.href,
  };
}

/**
 * Journey states where the workspace stays visible but a plan cannot be bought
 * in the guided flow. Existing invoices remain available through the billing
 * workspace irrespective of new invoice availability.
 */
const PAYMENT_BLOCKED_STEPS: readonly AgentRecommendedNextStep[] = [
  'contact_support',
  'complete_profile_basics',
  'publish_profile',
  'await_profile_approval',
  'await_agency_activation',
];

export function isAgentPaymentBlocked(
  status: { recommendedNextStep?: AgentRecommendedNextStep } | null | undefined,
) {
  return Boolean(
    status?.recommendedNextStep && PAYMENT_BLOCKED_STEPS.includes(status.recommendedNextStep),
  );
}

/** Existing journey copy for a payment-blocked state, or null. */
export function getAgentStatusBannerCopy(
  status: { recommendedNextStep?: AgentRecommendedNextStep } | null | undefined,
): { title: string; description: string } | null {
  if (!isAgentPaymentBlocked(status)) return null;
  const { title, description } = getAgentJourneyAction(status);
  return { title, description };
}

/** A professional review controls new purchases only, never an issued reference. */
export function getAgentInvoiceReviewAction(
  status: {
    approvalStatus?: string;
    reviewState?: AgentReviewState;
    recommendedNextStep?: AgentRecommendedNextStep;
  },
): AgentJourneyAction | null {
  if (status.approvalStatus === 'approved') return null;
  if (status.recommendedNextStep === 'contact_support' ||
      status.recommendedNextStep === 'verify_email' ||
      status.recommendedNextStep === 'await_agency_activation') return null;
  return getAgentJourneyAction({
    ...status,
    recommendedNextStep:
      status.approvalStatus === 'pending' && status.reviewState === 'submitted'
        ? 'await_profile_approval'
        : 'publish_profile',
  });
}
