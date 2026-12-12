import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgencySidebar } from './AgencySidebar';

const logout = vi.fn(async () => {});
const setLocation = vi.fn();

vi.mock('@/_core/hooks/useAuth', () => ({
  useAuth: () => ({ logout }),
}));

vi.mock('wouter', () => ({
  useLocation: () => ['/agency/overview', setLocation],
}));

describe('AgencySidebar logout', () => {
  beforeEach(() => {
    logout.mockClear();
    setLocation.mockClear();
  });

  it('logs out through the shared auth mechanism and returns to login', async () => {
    render(
      <AgencySidebar
        agencyName="Acme Realty"
        location="Johannesburg, Gauteng"
        activeWorkspace="overview"
        onNavigate={vi.fn()}
        mobileOpen={false}
        onMobileOpenChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /logout/i }));
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
    expect(setLocation).toHaveBeenCalledWith('/login');
  });
});
