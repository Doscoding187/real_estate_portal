import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setServerReportedCommercialEnabled } from '@/lib/commercialRuntime';

vi.mock('@/pages/JourneyComingSoonPage', () => ({
  default: ({ journey }: { journey: string }) => <p>held: {journey}</p>,
}));

import { CommercialJourneyGate } from './CommercialJourneyGate';

afterEach(() => setServerReportedCommercialEnabled(false));

describe('CommercialJourneyGate', () => {
  it('keeps /commercial held when Commercial is off', () => {
    setServerReportedCommercialEnabled(false);
    render(
      <CommercialJourneyGate>
        <p>commercial results page</p>
      </CommercialJourneyGate>,
    );

    expect(screen.getByText('held: commercial')).toBeInTheDocument();
    expect(screen.queryByText('commercial results page')).not.toBeInTheDocument();
  });

  it('opens /commercial only when the server reports Commercial on', () => {
    setServerReportedCommercialEnabled(true);
    render(
      <CommercialJourneyGate>
        <p>commercial results page</p>
      </CommercialJourneyGate>,
    );

    expect(screen.getByText('commercial results page')).toBeInTheDocument();
  });
});
