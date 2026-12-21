import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  commercialActivationMock,
  profileQueryMock,
  publishProfileMutationMock,
  saveProfileMutationMock,
  saveProfileMutateAsyncMock,
  setLocationMock,
  toastErrorMock,
  toastSuccessMock,
  uploadMutationMock,
} = vi.hoisted(() => ({
  commercialActivationMock: vi.fn(),
  profileQueryMock: vi.fn(),
  publishProfileMutationMock: vi.fn(),
  saveProfileMutationMock: vi.fn(),
  saveProfileMutateAsyncMock: vi.fn(),
  setLocationMock: vi.fn(),
  toastErrorMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  uploadMutationMock: vi.fn(),
}));

vi.mock('wouter', () => ({
  useLocation: () => ['/agent/setup', setLocationMock],
  useSearch: () => '',
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    billing: {
      commercialActivation: {
        useQuery: (...args: unknown[]) => commercialActivationMock(...args),
      },
    },
    agent: {
      getMyProfileOnboarding: {
        useQuery: (...args: unknown[]) => profileQueryMock(...args),
      },
      updateMyProfileOnboarding: {
        useMutation: (...args: unknown[]) => saveProfileMutationMock(...args),
      },
      publishProfile: {
        useMutation: (...args: unknown[]) => publishProfileMutationMock(...args),
      },
    },
    upload: {
      presign: {
        useMutation: (...args: unknown[]) => uploadMutationMock(...args),
      },
    },
  },
}));

vi.mock('@/components/location/LocationAutocomplete', () => ({
  LocationAutocomplete: ({
    onLocationSelect,
  }: {
    onLocationSelect: (location: unknown) => void;
  }) => (
    <button
      type="button"
      onClick={() =>
        onLocationSelect({
          name: 'Sandton',
          scope: 'locality',
          placeType: 'suburb',
          administrativeContext: 'Johannesburg, Gauteng',
          canonicalPlaceId: 'pl-place-01-6a145c6d642ba208a2c12de7',
        })
      }
    >
      Select Sandton coverage
    </button>
  ),
}));

vi.mock('sonner', () => ({
  toast: {
    error: (...args: unknown[]) => toastErrorMock(...args),
    loading: vi.fn(),
    success: (...args: unknown[]) => toastSuccessMock(...args),
  },
}));

import { AgentSetupWizard } from './AgentSetupWizard';

beforeEach(() => {
  vi.clearAllMocks();
  commercialActivationMock.mockReturnValue({
    data: {
      enabled: false,
      productAvailability: {
        agent_launch_access: false,
        agency_launch_access: false,
        developer_launch_access: false,
      },
    },
    isError: false,
    refetch: vi.fn(),
  });
  profileQueryMock.mockReturnValue({
    data: {
      agent: {
        displayName: 'Test Agent',
        phone: '+27820000000',
        socialLinks: {},
        areasServed: [],
      },
      reviewState: 'ready',
      entitlements: { profileCompletionScore: 100 },
    },
    isLoading: false,
  });
  saveProfileMutateAsyncMock.mockResolvedValue({
    entitlements: { profileCompletionScore: 100 },
    reviewState: 'ready',
    agent: { profileImage: '/test-agent.png', areasServed: [{ canonicalPlaceId: 'jhb' }] },
  });
  saveProfileMutationMock.mockReturnValue({
    data: null,
    isPending: false,
    mutateAsync: saveProfileMutateAsyncMock,
  });
  publishProfileMutationMock.mockReturnValue({
    isPending: false,
    mutateAsync: vi.fn().mockResolvedValue({ isPublic: true }),
  });
  uploadMutationMock.mockReturnValue({
    isPending: false,
    mutateAsync: vi.fn(),
  });
});

describe('AgentSetupWizard completion', () => {
  it('does not offer to edit when the persisted status cannot be loaded', async () => {
    const refetch = vi.fn();
    profileQueryMock.mockReturnValue({ isError: true, refetch });
    render(<AgentSetupWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalled();
    expect(saveProfileMutateAsyncMock).not.toHaveBeenCalled();
  });

  it('labels the licence field as the optional PPRA FFC number', async () => {
    render(<AgentSetupWizard />);
    for (let step = 0; step < 3; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    }
    expect(await screen.findByText('PPRA FFC number (optional)')).toBeDefined();
    expect(screen.queryByText('License Number')).toBeNull();
  });
  it('opens the preparation workspace after profile completion without forcing payment', async () => {
    const submit = vi.fn().mockResolvedValue({ isPublic: false });
    publishProfileMutationMock.mockReturnValue({ isPending: false, mutateAsync: submit });
    render(<AgentSetupWizard />);
    for (let step = 0; step < 4; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    }
    fireEvent.click(await screen.findByRole('button', { name: 'Submit for review' }));
    await waitFor(() => expect(setLocationMock).toHaveBeenCalledWith('/agent/dashboard'));
    expect(submit).toHaveBeenCalledWith({ submitForReview: true });
    expect(setLocationMock).not.toHaveBeenCalledWith('/agent/select-package');
  });
  it('saves an incomplete profile without presenting it as submitted for review', async () => {
    profileQueryMock.mockReturnValue({
      data: {
        agent: {
          displayName: 'Test Agent',
          phone: '+27820000000',
          socialLinks: {},
          areasServed: [{ canonicalPlaceId: 'jhb', label: 'Johannesburg, Gauteng' }],
          profileImage: '',
        },
        entitlements: { profileCompletionScore: 80 },
      },
      isLoading: false,
    });
    saveProfileMutateAsyncMock.mockResolvedValueOnce({
      entitlements: { profileCompletionScore: 80 },
      reviewState: 'incomplete',
      agent: { profileImage: '', areasServed: [{ canonicalPlaceId: 'jhb' }] },
    });
    const publishProfile = vi.fn();
    publishProfileMutationMock.mockReturnValue({ isPending: false, mutateAsync: publishProfile });

    render(<AgentSetupWizard />);
    for (let step = 0; step < 4; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    }
    fireEvent.click(
      await screen.findByRole('button', { name: 'Save profile and return to dashboard' }),
    );

    await waitFor(() => expect(setLocationMock).toHaveBeenCalledWith('/agent/dashboard'));
    expect(publishProfile).not.toHaveBeenCalled();
    expect(toastSuccessMock).toHaveBeenCalledWith(
      'Profile saved. Return to setup to finish your details and submit for review.',
    );
  });
  it('submits a typed canonical coverage identity instead of its display label', async () => {
    render(<AgentSetupWizard />);

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select Sandton coverage' }));
    expect(screen.getByText('Sandton, Johannesburg, Gauteng')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Save & Continue' }));
    await waitFor(() =>
      expect(saveProfileMutateAsyncMock).toHaveBeenCalledWith(
        expect.objectContaining({ areasServed: ['pl-place-01-6a145c6d642ba208a2c12de7'] }),
      ),
    );
  });

  it('requires an explicit resubmission after corrections', async () => {
    const data = {
      agent: { displayName: 'Test Agent', phone: '+27820000000', status: 'rejected' },
      reviewState: 'corrections',
    };
    profileQueryMock.mockReturnValue({ data, isLoading: false });
    saveProfileMutateAsyncMock.mockResolvedValueOnce(data);
    const submit = vi.fn().mockResolvedValue({ isPublic: false });
    publishProfileMutationMock.mockReturnValue({ isPending: false, mutateAsync: submit });
    render(<AgentSetupWizard />);
    for (let step = 0; step < 4; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    }
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Resubmit for review' }));
    await waitFor(() => expect(submit).toHaveBeenCalledWith({ submitForReview: true }));
    expect(toastSuccessMock).toHaveBeenCalledWith(expect.stringContaining('submitted for review'));
  });

  it('saves a corrected rejected profile without trying to republish it', async () => {
    profileQueryMock.mockReturnValue({
      data: {
        agent: {
          displayName: 'Test Agent',
          phone: '+27820000000',
          socialLinks: {},
          areasServed: [],
          status: 'rejected',
        },
        entitlements: { profileCompletionScore: 100 },
      },
      isLoading: false,
    });
    saveProfileMutateAsyncMock.mockResolvedValueOnce({ reviewState: 'incomplete' });
    const publishProfile = vi.fn();
    publishProfileMutationMock.mockReturnValue({
      isPending: false,
      mutateAsync: publishProfile,
    });

    render(<AgentSetupWizard />);

    expect(screen.getByText(/resubmit your profile/i)).toBeInTheDocument();
    for (let step = 0; step < 4; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    }
    fireEvent.click(
      await screen.findByRole('button', { name: 'Save profile and return to dashboard' }),
    );

    await waitFor(() => expect(setLocationMock).toHaveBeenCalledWith('/agent/dashboard'));
    expect(saveProfileMutateAsyncMock).toHaveBeenCalled();
    expect(publishProfile).not.toHaveBeenCalled();
    expect(toastSuccessMock).toHaveBeenCalledWith(
      'Profile saved. Return to setup to finish your details and submit for review.',
    );
  });

  it('restores the persisted onboarding step on first load', async () => {
    profileQueryMock.mockReturnValue({
      data: {
        agent: {
          displayName: 'Test Agent',
          phone: '+27820000000',
          socialLinks: {},
          profileImage: '/test-agent.png',
          areasServed: [
            { canonicalPlaceId: 'pl-place-01-dee61758ef3bda7cd1a258ad', label: 'Sandton' },
          ],
        },
        entitlements: { profileCompletionScore: 55 },
        onboardingStep: 3,
      },
      isLoading: false,
    });

    render(<AgentSetupWizard />);

    expect(await screen.findByText(/Step 3 of 5/)).toBeDefined();
  });

  it('never restores past an incomplete service-areas step', async () => {
    // Step 1 saved (phone + photo + default focus) reaches server milestone
    // 3 by score, but service areas (wizard step 2) are still empty: the
    // cursor must land on step 2, not skip it.
    profileQueryMock.mockReturnValue({
      data: {
        agent: {
          displayName: 'Test Agent',
          phone: '+27820000000',
          profileImage: 'https://example.com/agent.jpg',
          focus: 'both',
          socialLinks: {},
          areasServed: [],
        },
        entitlements: { profileCompletionScore: 50 },
        onboardingStep: 3,
      },
      isLoading: false,
    });

    render(<AgentSetupWizard />);

    expect(await screen.findByText(/Step 2 of 5/)).toBeDefined();
  });

  it('warns before skipping with unsaved changes instead of silently advancing', async () => {
    render(<AgentSetupWizard />);

    fireEvent.change(screen.getByDisplayValue('Test Agent'), {
      target: { value: 'Changed Agent' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));

    expect(await screen.findByText(/unsaved changes on this step/i)).toBeDefined();
    expect(screen.getByText(/Step 1 of 5/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Continue without saving' }));
    expect(await screen.findByText(/Step 2 of 5/)).toBeDefined();
  });
});
