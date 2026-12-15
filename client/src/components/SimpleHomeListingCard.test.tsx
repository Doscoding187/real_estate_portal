import { fireEvent, render, screen } from '@testing-library/react';
import { Building, Building2, House, Shield } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { SimpleHomeListingCard } from './SimpleHomeListingCard';

const cardProps = {
  id: '994001',
  title: 'Contemporary Sandton Townhouse',
  city: 'Johannesburg',
  suburb: 'Sandton',
  href: '/property/994001',
  price: 4_600_000,
  bedrooms: 3,
  bathrooms: 2,
  area: 150,
  yardSize: 300,
  parkingCount: 2,
  propertyType: 'house',
};

describe('SimpleHomeListingCard', () => {
  it('uses an approved public location label and tracks opening without changing its target', () => {
    const onOpen = vi.fn();
    render(
      <SimpleHomeListingCard
        {...cardProps}
        locationLabel="Sandton, Gauteng (approximate)"
        onOpen={onOpen}
      />,
    );
    expect(screen.getByText('Sandton, Gauteng (approximate)')).toBeInTheDocument();
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/property/994001');
    fireEvent.click(link);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
  it('prioritises the four useful house facts in a single compact row', () => {
    render(<SimpleHomeListingCard {...cardProps} />);

    expect(screen.getByText('150 m²')).toBeInTheDocument();
    expect(screen.getByText('3 Bed')).toBeInTheDocument();
    expect(screen.getByText('2 Bath')).toBeInTheDocument();
    expect(screen.getByText('300 m²')).toBeInTheDocument();
    expect(screen.queryByText('2 Parking')).not.toBeInTheDocument();
  });

  it('titleFirst puts the heading before a smaller price line (project cards)', () => {
    const { container } = render(
      <SimpleHomeListingCard
        {...cardProps}
        title="Sample Heights"
        price={1_250_000}
        titleFirst
        priceRangeLabel="R1 250 000 – R2 450 000"
        detailItems={[]}
      />,
    );
    const heading = screen.getByRole('heading', { name: 'Sample Heights' });
    const price = screen.getByText('R1 250 000 – R2 450 000');
    // Heading precedes the price in the card body, at a smaller size.
    expect(
      heading.compareDocumentPosition(price) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(heading.className).toContain('text-sm');
    expect(heading.className).toContain('font-bold');
    expect(price.className).toContain('text-[13px]');
    expect(price.className).toContain('font-medium');
    expect(container.querySelector('h3')?.textContent).toBe('Sample Heights');
  });

  it('titleFirst renders a classification badge icon and fixed two-row facts area', () => {
    const { container } = render(
      <SimpleHomeListingCard
        {...cardProps}
        title="Sample Heights"
        titleFirst
        badgeLabel="Security estate"
        badgeIcon={Shield}
        factRows={[
          [
            { key: 'apartments', icon: Building, label: 'Apartments' },
            { key: 'houses', icon: House, label: 'Houses' },
            { key: 'townhouses', icon: Building2, label: 'Townhouses' },
          ],
          [],
        ]}
      />,
    );
    // Classification badge keeps the understated white chip, slightly larger.
    const badge = screen.getByText('Security estate');
    expect(badge.className).toContain('bg-white/95');
    expect(badge.className).toContain('text-[10px]');
    expect(badge.querySelector('svg')).not.toBeNull();

    // Two named offerings plus compact "+1 more"; second row reserved empty
    // so the facts area height never changes with content.
    expect(screen.getByText('Apartments')).toBeInTheDocument();
    expect(screen.getByText('Houses')).toBeInTheDocument();
    expect(screen.queryByText('Townhouses')).not.toBeInTheDocument();
    expect(screen.getByText('+1 more')).toBeInTheDocument();
    const facts = container.querySelector('[data-testid="development-fact-rows"]');
    expect(facts).not.toBeNull();
    expect(facts?.className).toContain('h-[46px]');
    expect(facts?.children).toHaveLength(2);
  });

  it('exposes a separate, accessible saved-home action above the card link', () => {
    const onFavoriteClick = vi.fn();
    render(
      <SimpleHomeListingCard {...cardProps} isSaved={false} onFavoriteClick={onFavoriteClick} />,
    );

    const control = screen.getByRole('button', { name: 'Save property' });
    fireEvent.click(control);

    expect(onFavoriteClick).toHaveBeenCalledTimes(1);
    expect(control).toHaveAttribute('aria-pressed', 'false');
  });
});
