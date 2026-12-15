import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AgentListings from './AgentListings';

const harness = vi.hoisted(() => ({
  navigate: vi.fn(),
  inventory: vi.fn(),
  authored: vi.fn(),
  crm: vi.fn(),
  retry: vi.fn(),
  entitled: true,
  statusError: false,
}));
const privateListings = Array.from({ length: 50 }, (_, i) => ({
  id: 100 + i,
  title: `Fixture home ${String(i + 1).padStart(2, '0')}`,
  status: 'pending_review',
  approvalStatus: 'pending',
  propertyType: 'house',
  address: 'Example Street',
  suburb: 'Fixture suburb',
  pricing: { askingPrice: 100000 + i * 1000 },
  propertyDetails: {
    bedrooms: 3,
    bathrooms: 2,
    houseAreaM2: 99,
    erfSizeM2: 400,
    corePropertyInformation: {
      version: 1,
      internalArea: { status: 'known', valueM2: 70, unit: 'm2' },
      erfArea: { status: 'known', valueM2: 300, unit: 'm2' },
    },
  },
}));
vi.mock('@/_core/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1, role: 'agent' } }) }));
vi.mock('@/components/agent/AgentAppShell', () => ({
  AgentAppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('wouter', async () => {
  const actual = await vi.importActual<typeof import('wouter')>('wouter');
  return {
    ...actual,
    useLocation: () => ['/agent/listings', harness.navigate],
  };
});
vi.mock('@/hooks/useAgentOnboardingStatus', () => ({
  useAgentOnboardingStatus: () => ({
    status: {
      dashboardUnlocked: true,
      fullFeaturesUnlocked: true,
      entitlements: { canPublishListings: true },
    },
    isLoading: false,
    error: harness.statusError,
    retry: harness.retry,
  }),
}));
vi.mock('@/lib/agentJourney', () => ({
  getAgentJourneyAction: () => ({ waiting: false }),
  isAgentProfileJourneyStep: () => false,
  isAgentWorkspaceOpen: () => true,
  isAgentPlanEntitled: () => harness.entitled,
  isAgentPaymentBlocked: () => false,
  getPublishBlock: () => null,
  getAgentProfileCompletionDescription: () => '',
}));
vi.mock('@/lib/trpc', () => ({
  trpc: {
    useUtils: () => ({
      agent: { getMyListings: { invalidate: vi.fn() } },
      listing: { myListings: { invalidate: vi.fn() } },
    }),
    listing: {
      myListings: {
        useQuery: harness.authored,
      },
      delete: { useMutation: () => ({ mutate: vi.fn() }) },
      setLifecycle: { useMutation: () => ({ mutate: vi.fn() }) },
    },
    agent: {
      getMyListings: { useQuery: harness.inventory },
      getLeadsPipeline: { useQuery: harness.crm },
      deleteProperty: { useMutation: () => ({ mutate: vi.fn() }) },
    },
  },
}));

const live = {
  id: 900,
  sourceListingId: 217,
  title: 'Public fixture home',
  status: 'available',
  price: 500000,
  enquiries: 38,
  bedrooms: 3,
  bathrooms: 2,
  area: 90,
  internalAreaM2: '100.00',
  erfSizeM2: '500.00',
};
beforeEach(() => {
  vi.clearAllMocks();
  harness.entitled = true;
  harness.statusError = false;
  harness.inventory.mockReturnValue({ data: [live], isLoading: false, refetch: harness.retry });
  harness.authored.mockReturnValue({
    data: privateListings,
    isLoading: false,
    refetch: harness.retry,
  });
  harness.crm.mockReturnValue({
    data: {
      new: [
        { property: { id: 900 }, status: 'new' },
        { property: { id: 217 }, status: 'new' },
      ],
      closed: [{ property: { id: 900 }, status: 'closed' }],
    },
  });
  privateListings[0].propertyDetails.corePropertyInformation.erfArea.status = 'known';
  window.history.replaceState({}, '', '/agent/listings?tab=pending');
});
describe('agent inventory presentation (mocked frontend data)', () => {
  it('pages 50 loaded listings and resets to the first page when searching', () => {
    render(<AgentListings />);
    expect(screen.getAllByRole('article')).toHaveLength(12);
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByText('Showing 49–50 of 50 loaded listings')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search loaded listings' }), {
      target: { value: 'home 01' },
    });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('Showing 1–1 of 1 loaded listings')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Listing pages' })).not.toBeInTheDocument();
  });
  it('preserves the private source ID and exposes no public-view action for a pending listing', () => {
    render(<AgentListings />);
    const row = within(screen.getByRole('article', { name: 'Fixture home 01' }));
    fireEvent.click(row.getByRole('button', { name: 'Edit listing' }));
    expect(harness.navigate).toHaveBeenCalledWith('/listings/create?id=100&edit=true');
    expect(screen.queryByText('View public listing')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Grid', exact: true }));
    expect(screen.getAllByText('Private until approved and published')).toHaveLength(12);
  });
  it('uses canonical floor and yard values in listing order, keeping the two sizes distinct', () => {
    render(<AgentListings />);
    const details = within(screen.getByRole('article', { name: 'Fixture home 01' })).getByLabelText(
      'Property details',
    );
    expect(Array.from(details.children).map(item => item.getAttribute('aria-label'))).toEqual([
      'Floor size 70 square metres',
      '3 bedrooms',
      '2 bathrooms',
      'Erf or yard size 300 square metres',
    ]);
    expect(details).toHaveTextContent('70 m² floor');
    expect(details).toHaveTextContent('300 m² erf/yard');
    expect(details).not.toHaveTextContent('99 m²');
    expect(details).not.toHaveTextContent('400 m²');
  });
  it('does not show a stale yard alias when the canonical yard size is unknown', () => {
    privateListings[0].propertyDetails.corePropertyInformation.erfArea.status = 'unknown';
    render(<AgentListings />);
    const row = within(screen.getByRole('article', { name: 'Fixture home 01' }));
    expect(row.queryByLabelText(/Erf or yard size/)).not.toBeInTheDocument();
  });
  it('edits an active listing through its source ID rather than the public property ID', () => {
    window.history.replaceState({}, '', '/agent/listings');
    render(<AgentListings />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit listing' }));
    expect(harness.navigate).toHaveBeenCalledWith('/listings/create?id=217&edit=true');
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByText('2 enquiries')).toBeInTheDocument();
    expect(screen.getByLabelText('Floor size 100.00 square metres')).toBeInTheDocument();
    expect(screen.getByLabelText('Erf or yard size 500.00 square metres')).toBeInTheDocument();
  });
});

describe('agent inventory handoffs', () => {
  const go = (search = '') => window.history.replaceState({}, '', '/agent/listings' + search);
  it('uses the public property for an authorised enquiry count and a direct CRM link', () => {
    go();
    render(<AgentListings />);
    expect(harness.inventory).toHaveBeenCalledWith(
      { status: 'active', limit: 50 },
      expect.objectContaining({ enabled: true }),
    );
    expect(screen.queryByText('38 enquiries')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /2 enquiries.*1 new/ }));
    expect(harness.navigate).toHaveBeenCalledWith('/agent/leads?propertyId=900');
    fireEvent.click(screen.getByText(live.title));
    expect(harness.navigate).toHaveBeenCalledWith('/property/900');
  });
  it('does not imply zero enquiries or display stale counts when the CRM feed fails', () => {
    go();
    harness.crm.mockReturnValue({ isError: true, refetch: harness.retry });
    render(<AgentListings />);
    expect(screen.getByRole('alert')).toHaveTextContent('enquiry counts');
    expect(screen.queryByText(/^[0-9]+ enquiries/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Open CRM'));
    expect(harness.navigate).toHaveBeenCalledWith('/agent/leads?propertyId=900');
  });
  it('selects the exact rejected listing, shows review notes and preserves its ID when editing', () => {
    go('?tab=rejected&listingId=122');
    harness.authored.mockReturnValue({
      data: privateListings.map(row => ({
        ...row,
        status: 'rejected',
        rejectionReasons: '["poor_media_quality"]',
        rejectionNote: 'Replace the cover photo.',
      })),
    });
    render(<AgentListings />);
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('Replace the cover photo.')).toBeVisible();
    expect(screen.getByText(/Check the quality/)).toBeVisible();
    fireEvent.click(screen.getByText('Fix & resubmit'));
    expect(harness.navigate).toHaveBeenCalledWith('/listings/create?id=122&edit=true');
    expect(screen.queryByText('Open CRM')).not.toBeInTheDocument();
  });
  it('handles a stale link without opening an unrelated listing', () => {
    go('?tab=pending&listingId=5000');
    render(<AgentListings />);
    expect(screen.getByRole('status')).toHaveTextContent('isn’t in the current results');
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Show all/ }));
    expect(harness.navigate).toHaveBeenCalledWith('/agent/listings?tab=pending');
  });
  it.each(['active', 'draft'])('shows a retry instead of an empty portfolio on a %s error', tab => {
    go('?tab=' + tab);
    (tab === 'active' ? harness.inventory : harness.authored).mockReturnValue({
      isError: true,
      refetch: harness.retry,
    });
    render(<AgentListings />);
    expect(screen.queryByText('0 listings')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Try again'));
    expect(harness.retry).toHaveBeenCalledOnce();
  });
  it('offers existing saved work before starting another listing when the live feed is empty', () => {
    go();
    harness.inventory.mockReturnValue({ data: [] });
    harness.authored.mockReturnValue({ data: [{ ...privateListings[0], status: 'draft' }] });
    render(<AgentListings />);
    fireEvent.click(screen.getByText('Continue draft'));
    expect(harness.navigate).toHaveBeenCalledWith('/listings/create?id=100&edit=true');
  });
  it('removes cached listings on an entitlement lapse and makes no further inventory calls', () => {
    go();
    const page = render(<AgentListings />);
    expect(screen.getByText(live.title)).toBeVisible();
    harness.entitled = false;
    vi.clearAllMocks();
    page.rerender(<AgentListings />);
    expect(screen.queryByText(live.title)).not.toBeInTheDocument();
    expect(harness.inventory).not.toHaveBeenCalled();
    expect(harness.authored).not.toHaveBeenCalled();
    expect(harness.crm).not.toHaveBeenCalled();
  });
  it('does not fetch or expose inventory if account status is unavailable', () => {
    go();
    harness.statusError = true;
    render(<AgentListings />);
    expect(screen.queryByText(live.title)).not.toBeInTheDocument();
    expect(harness.inventory).not.toHaveBeenCalled();
    expect(harness.authored).not.toHaveBeenCalled();
    expect(harness.crm).not.toHaveBeenCalled();
  });
  it('does not share a public path for an archived record', () => {
    go('?tab=archived');
    harness.inventory.mockReturnValue({ data: [{ ...live, status: 'archived' }] });
    render(<AgentListings />);
    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'More actions for Public fixture home' }),
      { button: 0, ctrlKey: false, pointerType: 'mouse' },
    );
    expect(screen.queryByText('Copy property link')).not.toBeInTheDocument();
  });
  it('uses the status-specific property feed and keeps unpublished inventory off public links', () => {
    go('?tab=archived');
    harness.inventory.mockReturnValue({ data: [{ ...live, status: 'archived' }] });
    render(<AgentListings />);
    expect(harness.inventory).toHaveBeenCalledWith(
      { status: 'archived', limit: 50 },
      expect.anything(),
    );
    expect(screen.queryByRole('button', { name: live.title })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Drafts'));
    expect(harness.navigate).toHaveBeenCalledWith('/agent/listings?tab=draft');
  });
});
