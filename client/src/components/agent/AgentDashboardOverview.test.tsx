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
      getDashboardStats: { useQuery: () => ({ data: {} }) },
      getLeadsPipeline: { useQuery: mock.pipeline },
      getMyListings: { useQuery: mock.publicRows },
      getMyShowings: { useQuery: () => ({ data: [] }) },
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
    '/agent/listings' + (tab ? '?tab=' + tab : ''),
  );
  clickFirst(label);
  expect(mock.navigate).toHaveBeenCalledWith('/agent/listings' + (tab ? '?tab=' + tab : ''));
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
    ['/agent/listings?tab=rejected'],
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
