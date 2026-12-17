import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';

const { settingsQuery, saveMutation, toastSuccess, toastError } = vi.hoisted(() => ({
  settingsQuery: {
    current: {
      data: null as Record<string, any> | null,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    },
  },
  saveMutation: {
    options: null as any,
    isPending: false,
    mutate: vi.fn(),
    mode: 'success' as 'success' | 'error',
  },
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    useUtils: () => ({
      agency: {
        getDiscoverySettings: { invalidate: vi.fn() },
        listPublic: { invalidate: vi.fn() },
      },
    }),
    agency: {
      getDiscoverySettings: { useQuery: () => settingsQuery.current },
      saveDiscoverySettings: {
        useMutation: (options: any) => {
          saveMutation.options = options;
          return {
            isPending: saveMutation.isPending,
            mutate: (input: any, mutationOptions?: any) => {
              saveMutation.mutate(input);
              const callbacks = mutationOptions ?? options ?? {};
              if (saveMutation.mode === 'success') callbacks.onSuccess?.({ success: true });
              else
                callbacks.onError?.({
                  message: 'Selected service areas must be approved canonical places.',
                });
            },
          };
        },
      },
    },
  },
}));

vi.mock('@/components/location/CanonicalPlaceSelector', () => ({
  CanonicalPlaceSelector: ({
    onChange,
    label,
  }: {
    onChange: (selection: Record<string, unknown>) => void;
    label?: string;
  }) => (
    <div>
      <span>{label}</span>
      <button
        type="button"
        onClick={() =>
          onChange({
            canonicalPlaceId: 'pl-place-01-cccccccccccccccccccccccc',
            label: 'Bryanston',
            placeType: 'suburb',
            scope: 'locality',
            administrativeContext: null,
          })
        }
      >
        Select Bryanston
      </button>
    </div>
  ),
}));

vi.mock('sonner', () => ({
  toast: { success: toastSuccess, error: toastError },
}));

import { AgencyDiscoverySettingsWorkspace } from './AgencyDiscoverySettingsWorkspace';

function settingsData(overrides: Record<string, any> = {}) {
  return {
    agencyId: 601,
    slug: 'northline-realty',
    profile: {
      name: 'Northline Realty',
      description: 'Boutique agency',
      logoUrl: null,
      website: 'https://northline.example.test',
      email: 'hello@northline.example.test',
      phone: '+27110000000',
      city: 'Johannesburg',
      province: 'Gauteng',
    },
    coverageMode: 'declared',
    serviceAreas: [
      {
        canonicalPlaceId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
        name: 'Sandton, Johannesburg, Gauteng',
        type: 'suburb',
        url: null,
      },
    ],
    services: ['property_sales'],
    propertySpecialisations: ['residential_property'],
    publicProfile: {
      eligible: true,
      isVerified: true,
      hasActivePaidEntitlement: true,
      requirements: [],
    },
    ...overrides,
  };
}

describe('AgencyDiscoverySettingsWorkspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    saveMutation.mode = 'success';
    saveMutation.isPending = false;
    settingsQuery.current = {
      data: settingsData(),
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    };
  });

  afterEach(() => {
    cleanup();
  });

  it('shows loading and failure states with retry', () => {
    settingsQuery.current = {
      data: null,
      isLoading: true,
      isError: false,
      refetch: vi.fn(),
    };
    const { rerender } = render(<AgencyDiscoverySettingsWorkspace />);
    expect(screen.getByRole('status').textContent).toContain('Loading discovery settings');

    const refetch = vi.fn();
    settingsQuery.current = { data: null, isLoading: false, isError: true, refetch };
    rerender(<AgencyDiscoverySettingsWorkspace />);
    expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('loads declarations, distinguishes self-declared labels, and saves the full draft', async () => {
    render(<AgencyDiscoverySettingsWorkspace />);

    expect(screen.getByTestId('agency-public-profile-status').textContent).toBe(
      'Visible in public agency discovery',
    );
    expect(screen.getByDisplayValue('Northline Realty')).toBeInTheDocument();
    expect(screen.getByText('Sandton, Johannesburg, Gauteng')).toBeInTheDocument();
    expect(screen.getByText(/not independently verified credentials/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Property sales')).toBeChecked();
    expect(screen.getByLabelText('Residential property')).toBeChecked();
    expect(screen.getByLabelText('Rentals and letting')).not.toBeChecked();

    fireEvent.change(screen.getByLabelText('Public phone'), {
      target: { value: '082 555 1212' },
    });
    fireEvent.click(screen.getByLabelText('Rentals and letting'));
    fireEvent.click(screen.getByRole('button', { name: 'Select Bryanston' }));
    expect(screen.getByText('Bryanston')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save discovery settings' }));

    expect(saveMutation.mutate).toHaveBeenCalledWith({
      profile: expect.objectContaining({
        name: 'Northline Realty',
        phone: '082 555 1212',
      }),
      coverage: {
        mode: 'declared',
        canonicalPlaceIds: [
          'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
          'pl-place-01-cccccccccccccccccccccccc',
        ],
      },
      services: ['property_sales', 'rentals_and_letting'],
      propertySpecialisations: ['residential_property'],
    });
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Discovery settings saved.'),
    );
    expect(toastSuccess).toHaveBeenCalled();
  });

  it('supports explicitly clearing declared coverage and switching to team fallback', () => {
    render(<AgencyDiscoverySettingsWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear declared coverage' }));
    expect(screen.getByText(/explicitly clears your declared coverage/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save discovery settings' }));
    expect(saveMutation.mutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        coverage: { mode: 'declared', canonicalPlaceIds: [] },
      }),
    );

    fireEvent.change(screen.getByLabelText('Coverage source'), {
      target: { value: 'team_derived' },
    });
    expect(screen.queryByRole('button', { name: 'Select Bryanston' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save discovery settings' }));
    expect(saveMutation.mutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        coverage: { mode: 'team_derived', canonicalPlaceIds: [] },
      }),
    );
  });

  it('rehydrates the saved draft after refetch so cleared declarations cannot reappear', () => {
    const { rerender } = render(<AgencyDiscoverySettingsWorkspace />);
    expect(screen.getByText('Sandton, Johannesburg, Gauteng')).toBeInTheDocument();

    settingsQuery.current = {
      data: settingsData({
        coverageMode: 'team_derived',
        serviceAreas: [],
      }),
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    };
    rerender(<AgencyDiscoverySettingsWorkspace />);

    expect(screen.queryByText('Sandton, Johannesburg, Gauteng')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Coverage source'), {
      target: { value: 'declared' },
    });
    expect(screen.queryByText('Sandton, Johannesburg, Gauteng')).not.toBeInTheDocument();
  });

  it('renders eligibility requirements and preserves the draft when saving fails', async () => {
    settingsQuery.current = {
      data: settingsData({
        publicProfile: {
          eligible: false,
          isVerified: true,
          hasActivePaidEntitlement: false,
          requirements: ['Active Agency Launch Access is required before public visibility.'],
        },
      }),
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    };
    saveMutation.mode = 'error';
    render(<AgencyDiscoverySettingsWorkspace />);

    expect(screen.getByTestId('agency-public-profile-status').textContent).toBe(
      'Not publicly visible yet',
    );
    expect(screen.getByText(/Active Agency Launch Access is required/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Draft description preserved' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save discovery settings' }));

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'Selected service areas must be approved canonical places.',
      ),
    );
    expect(screen.getByDisplayValue('Draft description preserved')).toBeInTheDocument();
    expect(toastError).toHaveBeenCalled();
  });
});
