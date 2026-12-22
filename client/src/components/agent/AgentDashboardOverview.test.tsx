import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AgentOnboardingStatus } from '@/hooks/useAgentOnboardingStatus';
import { AgentDashboardOverview } from './AgentDashboardOverview';

const mock = vi.hoisted(() => ({
  navigate: vi.fn(),
  authored: vi.fn(),
  publicRows: vi.fn(),
  pipeline: vi.fn(),
  retry: vi.fn(),
  showings: vi.fn(),
  stats: vi.fn(),
}));
vi.mock('wouter', async importOriginal => ({
  ...(await importOriginal<typeof import('wouter')>()),
  useLocation: () => ['/agent/dashboard', mock.navigate],
}));
vi.mock('@/_core/hooks/useAuth', () => ({
  useAuth: () => ({ user: { name: 'Test Agent', role: 'agent' } }),
}));
vi.mock('@/lib/trpc', () => ({
  trpc: {
    agent: {
      getDashboardStats: { useQuery: mock.stats },
      getLeadsPipeline: { useQuery: mock.pipeline },
      getMyListings: { useQuery: mock.publicRows },
      getMyShowings: { useQuery: mock.showings },
      getNotifications: { useQuery: () => ({ data: [] }) },
      getPresenceSummary: { useQuery: () => ({}) },
      recordSurfaceView: { useMutation: () => ({ mutate: vi.fn() }) },
    },
    billing: { agentWorkspace: { useQuery: () => ({}) } },
    listing: { myListings: { useQuery: mock.authored } },
  },
}));

const draft = { id: 24, title: 'Garden cottage', status: 'draft', updatedAt: '2026-12-10' };
const enquiry = { id: 37, name: 'Example', status: 'new', createdAt: '2026-12-14' };
function dashboard(paid = true) {
  const status = {
    onboardingStep: 4,
    approvalStatus: 'approved',
    recommendedNextStep: paid ? 'dashboard' : 'select_package',
    launchAccess: { paid },
    profile: { slug: 'test-agent' },
    entitlements: { canPublishListings: paid, canReceiveLeads: paid },
  } as AgentOnboardingStatus;
  render(<AgentDashboardOverview onboardingStatus={status} agentLaunchAccessAvailable />);
}
function clickFirst(name: string) {
  fireEvent.click(screen.getAllByRole('button', { name })[0]);
}
beforeEach(() => {
  mock.stats.mockReturnValue({ data: {} });
  mock.showings.mockReturnValue({ data: [] });
  mock.authored.mockReturnValue({ data: [] });
  mock.publicRows.mockReturnValue({ data: [] });
  mock.pipeline.mockReturnValue({
    data: { new: [], contacted: [], viewing: [], offer: [], closed: [] },
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('offers creation only for an empty, loaded workspace', () => {
  dashboard();
  clickFirst('Add your first listing');
  expect(mock.navigate).toHaveBeenCalledWith('/listings/create');
});
it('shows live sale and rental inventory while excluding sold and let rows from active listings', () => {
  mock.publicRows.mockReturnValue({
    data: [
      { id: 101, title: 'Live sale', status: 'available', listingType: 'sale', city: 'Cape Town', pricing: { askingPrice: 2000000 } },
      { id: 102, title: 'Live rental', status: 'published', listingType: 'rent', city: 'Cape Town', pricing: { monthlyRent: 15000 } },
      { id: 103, title: 'Sold home', status: 'sold', listingType: 'sale', city: 'Cape Town' },
      { id: 104, title: 'Rented apartment', status: 'rented', listingType: 'rent', city: 'Cape Town' },
    ],
  });

  dashboard();

  expect(screen.getAllByText('Active listings')).toHaveLength(2);
  expect(screen.getByText('Live sale')).toBeTruthy();
  expect(screen.getByText('Live rental')).toBeTruthy();
  expect(screen.getByText(/R\s?15\s?000.*month/i)).toBeTruthy();
  expect(screen.queryByText('Sold home')).toBeNull();
  expect(screen.queryByText('Rented apartment')).toBeNull();
});
it('loads active inventory independently of the latest closed history and reports its numeric total', () => {
  const rental = { id: 9, title: 'Older live rental', status: 'published', listingType: 'rent', city: 'Cape Town', pricing: { monthlyRent: 12000 } };
  mock.publicRows.mockImplementation((input: { status?: string }) => ({
    data: input?.status === 'active' ? [rental] : Array.from({ length: 50 }, (_, index) => ({
      id: index + 100,
      title: 'Closed ' + index,
      status: 'closed',
      listingType: 'sale',
    })),
  }));

  dashboard();

  expect(mock.publicRows).toHaveBeenCalledWith({ status: 'active', limit: 50 }, expect.anything());
  expect(screen.getByText('Older live rental')).toBeTruthy();
  expect(screen.getByText('1', { selector: 'strong' })).toBeTruthy();
});
it('opens the most recently edited private draft without a second list search', () => {
  mock.authored.mockReturnValue({ data: [draft, { ...draft, id: 81, updatedAt: '2026-12-13' }] });
  dashboard();
  clickFirst('Continue draft');
  expect(mock.navigate).toHaveBeenCalledWith('/listings/create?id=81&edit=true');
});
it('does not construct an editor URL with an unusable source ID', () => {
  mock.authored.mockReturnValue({ data: [{ ...draft, id: 0 }] });
  dashboard();
  clickFirst('Continue draft');
  expect(mock.navigate).toHaveBeenCalledWith('/agent/listings?tab=draft');
});
it.each([
  ['pending_review', 'View review status', 'pending'],
  ['rejected', 'Review feedback', 'rejected'],
  ['archived', 'Manage listings', ''],
])('recognises %s inventory as prior work', (status, label, tab) => {
  mock.authored.mockReturnValue({ data: [{ ...draft, status }] });
  dashboard();
  expect(screen.queryByText('Add your first listing')).toBeNull();
  expect(screen.getByRole('link', { name: 'Open active listings' })).toHaveAttribute(
    'href',
    '/agent/listings' + (tab ? '?tab=' + tab + '&listingId=24' : ''),
  );
  clickFirst(label);
  expect(mock.navigate).toHaveBeenCalledWith(
    '/agent/listings' + (tab ? '?tab=' + tab + '&listingId=24' : ''),
  );
});
it('opens the public property using its public ID, never the authoring ID', () => {
  mock.authored.mockReturnValue({ data: [{ ...draft, status: 'published' }] });
  mock.publicRows.mockReturnValue({
    data: [{ ...draft, status: 'available', sourceListingId: 24, id: 192 }],
  });
  dashboard();
  clickFirst('View property');
  expect(mock.navigate).toHaveBeenCalledWith('/property/192');
});
it('opens a profile enquiry even before the first property goes live', () => {
  mock.pipeline.mockReturnValue({
    data: { new: [enquiry], contacted: [], viewing: [], offer: [], closed: [] },
  });
  dashboard();
  clickFirst('Open enquiry');
  expect(mock.navigate).toHaveBeenCalledWith('/agent/leads?leadId=37');
});
it('does not present failed requests as no work and retries only failed feeds', () => {
  mock.pipeline.mockReturnValue({ isError: true, refetch: mock.retry });
  mock.authored.mockReturnValue({ isError: true, refetch: mock.retry });
  dashboard();
  expect(screen.queryByText(/No active leads|Add your first listing/)).toBeNull();
  clickFirst('Retry listings');
  clickFirst('Retry enquiries');
  expect(mock.retry).toHaveBeenCalledTimes(2);
});
it('waits for private inventory before suggesting a first listing', () => {
  mock.authored.mockReturnValue({ isLoading: true });
  dashboard();
  expect(screen.queryByText('Add your first listing')).toBeNull();
});
it('does not give a locked agent a direct draft or enquiry action', () => {
  mock.authored.mockReturnValue({ data: [draft] });
  dashboard(false);
  expect(screen.queryByText(/Continue draft|Open enquiry/)).toBeNull();
});

it('hides cached customer and listing details if the entitlement lapses', () => {
  mock.pipeline.mockReturnValue({
    data: { new: [enquiry], contacted: [], viewing: [], offer: [], closed: [] },
  });
  mock.publicRows.mockReturnValue({ data: [{ ...draft, status: 'available' }] });
  dashboard(false);
  expect(screen.queryByText(enquiry.name)).toBeNull();
  expect(screen.queryByText(draft.title)).toBeNull();
  expect(screen.queryByRole('link', { name: 'Open lead for Example' })).toBeNull();
});

it('prioritises an enquiry but keeps rejected inventory recoverable', () => {
  mock.authored.mockReturnValue({ data: [{ ...draft, status: 'rejected' }] });
  mock.pipeline.mockReturnValue({
    data: { new: [enquiry], contacted: [], viewing: [], offer: [], closed: [] },
  });
  dashboard();
  clickFirst('Open enquiry');
  clickFirst('Review feedback');
  expect(mock.navigate.mock.calls).toEqual([
    ['/agent/leads?leadId=37'],
    ['/agent/listings?tab=rejected&listingId=24'],
  ]);
});

it('keeps actions available for all new enquiries without guessing which one to open', () => {
  mock.pipeline.mockReturnValue({
    data: {
      new: [enquiry, { ...enquiry, id: 55 }],
      contacted: [],
      viewing: [],
      offer: [],
      closed: [],
    },
  });
  dashboard();
  clickFirst('Open enquiries');
  expect(mock.navigate).toHaveBeenCalledWith('/agent/leads');
});

it('filters due work to open leads through today and opens the correct conversation', () => {
  const overdue = {
    ...enquiry,
    id: 53,
    status: 'contacted',
    name: 'Lerato',
    nextFollowUp: new Date(Date.now() - 86400000),
  };
  mock.pipeline.mockReturnValue({
    data: {
      new: [enquiry],
      contacted: [
        overdue,
        { ...overdue, id: 54, name: 'Future', nextFollowUp: new Date(Date.now() + 172800000) },
        { ...overdue, id: 55, name: 'Unknown', nextFollowUp: 'invalid' },
      ],
      viewing: [],
      offer: [],
      closed: [{ ...overdue, id: 56, name: 'Completed', status: 'closed' }],
    },
  });
  dashboard();
  expect(screen.getByText('1 overdue')).toBeTruthy();
  clickFirst('Follow-ups');
  expect(screen.queryByRole('button', { name: 'Open enquiry' })).toBeNull();
  expect(screen.getByText('Follow up with Lerato')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Follow up' })).toHaveLength(1);
  clickFirst('Follow up');
  expect(mock.navigate).toHaveBeenCalledWith('/agent/leads?leadId=53');
  clickFirst('All');
  expect(screen.getByRole('button', { name: 'Open enquiry' })).toBeTruthy();
});
it('hides cached follow-up priorities after access ends', () => {
  mock.pipeline.mockReturnValue({
    data: {
      new: [],
      contacted: [{ ...enquiry, status: 'contacted', nextFollowUp: new Date(0) }],
      viewing: [],
      offer: [],
      closed: [],
    },
  });
  dashboard(false);
  expect(screen.queryByText(/Follow up with Example/)).toBeNull();
});

it('keeps every enquiry actionable and resolves the specific land and property contexts', () => {
  mock.pipeline.mockReturnValue({
    data: {
      new: [
        { ...enquiry, land: { title: 'Klein plot' } },
        { ...enquiry, id: 72, name: 'Sam', property: { title: 'Linden house' } },
      ],
    },
  });
  dashboard();
  clickFirst('Enquiries');
  const buttons = screen.getAllByRole('button', { name: 'Open enquiry' });
  expect(buttons).toHaveLength(2);
  fireEvent.click(buttons[1]);
  expect(mock.navigate).toHaveBeenCalledWith('/agent/leads?leadId=72');
});
it('keeps closed outcomes visible in the CRM without scheduling them as open work', () => {
  mock.pipeline.mockReturnValue({
    data: {
      won: [{ ...enquiry, name: 'Won client', status: 'converted', nextFollowUp: new Date(0) }],
      lost: [{ ...enquiry, name: 'Lost client', status: 'lost', nextFollowUp: new Date(0) }],
    },
  });
  dashboard();
  expect(screen.getByText('Active leads · 0')).toBeTruthy();
  expect(screen.queryByText(/Follow up with/)).toBeNull();
  clickFirst('Won leads, 1');
  expect(screen.getByRole('link', { name: 'Open lead for Won client' })).toHaveAttribute(
    'href',
    '/agent/leads?leadId=37',
  );
  clickFirst('Lost leads, 1');
  expect(screen.getByRole('link', { name: 'Open lead for Lost client' })).toBeTruthy();
});
it('uses the public property id for the filtered inbox and separate authoring ids for viewings', () => {
  mock.authored.mockReturnValue({ data: [{ ...draft, title: 'Private title' }] });
  mock.publicRows.mockReturnValue({
    data: [{ ...draft, status: 'available', id: 25, title: 'Public title' }],
  });
  mock.showings.mockReturnValue({
    data: [{ id: 4, scheduledAt: new Date(), status: 'completed', propertyId: 25, listingId: 24 }],
  });
  dashboard();
  expect(screen.getByRole('link', { name: 'Open leads for Public title' })).toHaveAttribute(
    'href',
    '/agent/leads?propertyId=25',
  );
  const viewing = screen.getByRole('link', { name: /Public title Completed/ });
  expect(viewing.getAttribute('href')).toMatch(/^\/agent\/productivity\?tab=calendar&date=/);
});
it('keeps today correct during week navigation, ignores cancelled visits and passes the selected date to booking', () => {
  const today = new Date();
  const next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7);
  const day = (date: Date) =>
    [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');
  mock.showings.mockImplementation(({ startDate }: { startDate: string }) => ({
    data:
      new Date(startDate) > today
        ? []
        : [
            { id: 4, scheduledAt: today, status: 'completed' },
            { id: 7, scheduledAt: today, status: 'cancelled' },
          ],
  }));
  dashboard();
  clickFirst('Next week');
  expect(screen.getByRole('link', { name: 'Open viewings today' })).toHaveAccessibleDescription(
    '1 Open calendar',
  );
  expect(screen.getByRole('link', { name: 'Book a viewing' })).toHaveAttribute(
    'href',
    '/agent/productivity?tab=calendar&date=' + day(next) + '&book=1',
  );
  clickFirst('Today');
  expect(screen.getByRole('link', { name: 'Calendar' })).toHaveAttribute(
    'href',
    '/agent/productivity?tab=calendar&date=' + day(today),
  );
});
it('does not treat a failed stats count as an empty inventory', () => {
  mock.stats.mockReturnValue({ isError: true, refetch: mock.retry });
  dashboard();
  expect(screen.queryByText('Add your first listing')).toBeNull();
  clickFirst('Retry listings');
  expect(mock.retry).toHaveBeenCalledTimes(1);
});
