import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useQuery } = vi.hoisted(() => ({ useQuery: vi.fn() }));

vi.mock('@/lib/trpc', () => ({
  trpc: { properties: { searchDevelopments: { useQuery } } },
}));

import { NewDevelopmentsModule } from './NewDevelopmentsModule';
import { ResearchGuidesSection } from './ResearchGuidesSection';
import { ToolsServicesSection } from './ToolsServicesSection';

describe('NewDevelopmentsModule', () => {
  beforeEach(() => {
    useQuery.mockReset();
  });

  it('renders live project cards from the developments search', () => {
    useQuery.mockReturnValue({
      data: {
        items: [
          {
            id: 11,
            name: 'Live Example Project',
            canonicalRoute: '/new-developments/live-example',
            images: [],
            locationLabels: ['Centurion', 'Gauteng'],
            priceFrom: 895000,
            bedroomRange: { min: 1, max: 3 },
            status: 'selling',
          },
        ],
      },
      isLoading: false,
    });

    render(<NewDevelopmentsModule selectedProvince="Gauteng" />);

    expect(screen.getByText('Live Example Project')).toBeInTheDocument();
    expect(screen.getByText(/Selling now/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /explore project/i })).toHaveAttribute(
      'href',
      '/new-developments/live-example',
    );
  });

  it('keeps an honest compact empty panel when no projects are published', () => {
    useQuery.mockReturnValue({ data: { items: [] }, isLoading: false });

    render(<NewDevelopmentsModule selectedProvince="Gauteng" />);

    expect(screen.getByText(/New projects in Gauteng will appear here/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /view all developments/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/new-developments'),
    );
  });
});

describe('ToolsServicesSection', () => {
  it('switches audience tabs between real destination tiles', () => {
    render(<ToolsServicesSection />);

    expect(screen.getByRole('link', { name: /buy a home/i })).toHaveAttribute(
      'href',
      '/property-for-sale',
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Professionals' }));

    expect(screen.getByRole('link', { name: /join as an agent/i })).toHaveAttribute(
      'href',
      '/advertise/sell/agents',
    );
    expect(screen.getByRole('link', { name: /join as a developer/i })).toHaveAttribute(
      'href',
      '/advertise/sell/developers',
    );
  });
});

describe('ResearchGuidesSection', () => {
  it('switches editorial tabs and links to real guide destinations', () => {
    render(<ResearchGuidesSection />);

    expect(screen.getByText('Johannesburg neighbourhoods, compared')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Market knowledge' }));

    expect(screen.getByText(/Reading asking prices/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /read more/i }).length).toBeGreaterThan(0);
  });
});
