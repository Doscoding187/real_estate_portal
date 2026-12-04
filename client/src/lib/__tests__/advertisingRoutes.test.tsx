import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Renders the REAL App route tree (and the real DeveloperRoutes tree) at each
 * advertising URL. Only leaf pages, auth and data hooks are stubbed, so a
 * shadowing public route, a `:rest*` mismatch or a NotFound fallthrough fails.
 */
vi.mock('@/pages/NotFound', () => ({ default: () => <div data-testid="not-found" /> }));
vi.mock('./../../pages/Home', () => ({ default: () => <div data-testid="home" /> }));
vi.mock('./../../pages/AgentPublicProfile', () => ({
  default: () => <div data-testid="agent-profile" />,
}));
vi.mock('./../../pages/CanonicalPlacePage', () => ({
  default: () => <div data-testid="canonical-place" />,
}));
vi.mock('./../../pages/DeveloperPublisherPage', () => ({
  default: () => <div data-testid="developer-profile" />,
}));
vi.mock('./../../pages/agency/AgencyDashboard', () => ({
  default: () => <div data-testid="agency-dashboard" />,
}));
vi.mock('@/pages/DeveloperPublisherPage', () => ({
  default: () => <div data-testid="developer-profile" />,
}));
vi.mock('@/components/RequireRole', () => ({
  RequireRole: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('./../../components/ApiAvailabilityBoundary', () => ({
  ApiAvailabilityGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('./../../hooks/useGuestDataMigration', () => ({ useGuestDataMigration: () => undefined }));
vi.mock('./../../hooks/useKeyboardMode', () => ({ useKeyboardMode: () => undefined }));
vi.mock('@/components/agent/AgentAppShell', () => ({
  AgentAppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/developer/DeveloperLayout', () => ({
  DeveloperLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/_core/hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 1, role: 'property_developer' },
    loading: false,
    isAuthenticated: true,
  }),
}));
vi.mock('@/hooks/useDeveloperOnboardingStatus', () => ({
  useDeveloperOnboardingStatus: () => ({
    status: { hasProfile: true, profileRejected: false, profileStatus: 'approved' },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/features/advertising/AdvertisingWorkspace', () => ({
  AdvertisingWorkspace: ({ kind }: { kind: string }) => (
    <div data-testid="advertising-workspace" data-kind={kind} />
  ),
}));

import { Router } from '../../App';

async function visit(url: string) {
  window.history.pushState({}, '', url);
  render(<Router />);
  await waitFor(
    () => {
      const done =
        screen.queryByTestId('advertising-workspace') ??
        screen.queryByTestId('agency-dashboard') ??
        screen.queryByTestId('not-found') ??
        screen.queryByTestId('agent-profile') ??
        screen.queryByTestId('developer-profile') ??
        screen.queryByTestId('canonical-place');
      expect(done).not.toBeNull();
    },
    { timeout: 8000 },
  );
}

afterEach(() => cleanup());

describe('advertising routes render the workspace, not a profile or NotFound', () => {
  it.each(['/agent/advertising', '/agent/advertising/book', '/agent/advertising/123'])(
    '%s',
    async url => {
      await visit(url);
      expect(screen.getByTestId('advertising-workspace')).toHaveAttribute('data-kind', 'agent');
      expect(screen.queryByTestId('agent-profile')).toBeNull();
    },
  );

  it.each(['/developer/advertising', '/developer/advertising/book', '/developer/advertising/123'])(
    '%s',
    async url => {
      await visit(url);
      expect(screen.getByTestId('advertising-workspace')).toHaveAttribute('data-kind', 'developer');
      expect(screen.queryByTestId('not-found')).toBeNull();
      expect(screen.queryByTestId('canonical-place')).toBeNull();
    },
  );

  it.each(['/agency/advertising', '/agency/advertising/book', '/agency/advertising/123'])(
    '%s reaches the agency workspace shell',
    async url => {
      await visit(url);
      expect(screen.getByTestId('agency-dashboard')).toBeInTheDocument();
    },
  );
});
