import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuth } from '@/_core/hooks/useAuth';
import { EnhancedNavbar } from '@/components/EnhancedNavbar';
import { useLocation } from 'wouter';

vi.mock('@/_core/hooks/useAuth', () => ({
  useAuth: vi.fn(),
}));

vi.mock('wouter', () => ({
  Link: ({
    href,
    children,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useLocation: vi.fn(),
}));

vi.mock('@/components/LocationAutosuggest', () => ({
  LocationAutosuggest: () => <input aria-label="Location search" />,
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    locationPages: {
      getPopularCities: { useQuery: () => ({ data: [], isLoading: false, isError: false }) },
      getCityData: { useQuery: () => ({ data: undefined, isLoading: false, isError: false }) },
    },
  },
}));

const mockUseAuth = useAuth as ReturnType<typeof vi.fn>;
const mockUseLocation = useLocation as ReturnType<typeof vi.fn>;

describe('EnhancedNavbar overlay variant', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({ user: null, logout: vi.fn() });
    mockUseLocation.mockReturnValue(['/', vi.fn()]);
    window.scrollY = 0;
  });

  it('default render has no overlay class or attribute', () => {
    render(<EnhancedNavbar />);
    const nav = screen.getByRole('navigation', { name: 'Main platform navigation' });
    expect(nav.className).toBe('public-navbar');
    expect(nav).not.toHaveAttribute('data-navbar-overlay');
  });

  it('overlay adds the class, is clear at the top and turns solid after scrolling', () => {
    render(<EnhancedNavbar overlay />);
    const nav = screen.getByRole('navigation', { name: 'Main platform navigation' });
    expect(nav).toHaveClass('public-navbar', 'public-navbar--overlay');
    expect(nav).toHaveAttribute('data-navbar-overlay', 'top');
    act(() => {
      window.scrollY = 200;
      window.dispatchEvent(new Event('scroll'));
    });
    expect(nav).toHaveAttribute('data-navbar-overlay', 'solid');
  });
});
