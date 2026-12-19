import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceTransaction } from './WorkspaceTransaction';

const router = vi.hoisted(() => ({
  navigate: vi.fn(),
  path: '/agent/leads',
  search: 'leadId=42&source=email',
}));
vi.mock('wouter', async importOriginal => ({
  ...(await importOriginal<typeof import('wouter')>()),
  useLocation: () => [router.path, router.navigate],
  useSearch: () => router.search,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  router.path = '/agent/leads';
  router.search = 'leadId=42&source=email';
});

it('switches transaction using the real control and preserves deep-link query values', () => {
  render(<WorkspaceTransaction />);

  fireEvent.click(screen.getByRole('button', { name: 'Rentals' }));

  expect(router.navigate).toHaveBeenCalledOnce();
  const target = router.navigate.mock.calls[0][0] as string;
  const url = new URL(target, 'https://workspace.test');
  expect(url.pathname).toBe('/agent/leads');
  expect(url.searchParams.get('transaction')).toBe('rent');
  expect(url.searchParams.get('leadId')).toBe('42');
  expect(url.searchParams.get('source')).toBe('email');
});

it('announces the current filter and removes only transaction when returning to all work', () => {
  router.search = 'transaction=sale&leadId=42';
  render(<WorkspaceTransaction />);

  expect(screen.getByRole('button', { name: 'Sales' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'All work' }));

  const url = new URL(router.navigate.mock.calls[0][0] as string, 'https://workspace.test');
  expect(url.searchParams.has('transaction')).toBe(false);
  expect(url.searchParams.get('leadId')).toBe('42');
});
