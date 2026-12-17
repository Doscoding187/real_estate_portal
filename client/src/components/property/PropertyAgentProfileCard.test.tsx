import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('wouter', () => ({
  Link: ({
    children,
    href,
    ...rest
  }: { children: ReactNode; href: string } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { PropertyAgentProfileCard } from './PropertyAgentProfileCard';

function renderCard(agencyHref: string | null) {
  return render(
    <PropertyAgentProfileCard
      href="/agents/amina-nkosi"
      name="Amina Nkosi"
      role="Property practitioner"
      agency="North Star Realty"
      agencyHref={agencyHref}
      activeListings={2}
    />,
  );
}

describe('PropertyAgentProfileCard', () => {
  it('links the agency name to its public profile when attribution provides a slug', () => {
    renderCard('/agencies/north-star-realty');

    expect(screen.getByRole('link', { name: 'North Star Realty' })).toHaveAttribute(
      'href',
      '/agencies/north-star-realty',
    );
    expect(screen.getByRole('link', { name: /view agent profile/i })).toHaveAttribute(
      'href',
      '/agents/amina-nkosi',
    );
  });

  it('keeps the agency name as plain text when no reliable profile slug is available', () => {
    renderCard(null);

    expect(screen.getByText('North Star Realty').tagName).toBe('P');
    expect(screen.queryByRole('link', { name: 'North Star Realty' })).not.toBeInTheDocument();
  });
});
