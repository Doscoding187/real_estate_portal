import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const { showingsQuery, inventoryQuery, statusMutation, bookingMutation, bookingSuccess, navigate } = vi.hoisted(() => ({
  showingsQuery: vi.fn(),
  inventoryQuery: vi.fn(),
  statusMutation: vi.fn(),
  bookingMutation: vi.fn(),
  bookingSuccess: vi.fn(),
  navigate: vi.fn(),
}));
vi.mock('wouter', () => ({ useLocation: () => ['/agent/productivity', navigate] }));
vi.mock('@/lib/trpc', () => ({
  trpc: {
    useUtils: () => ({ agent: {
      getMyShowings: { invalidate: vi.fn() },
      getDashboardStats: { invalidate: vi.fn() },
      getActivationMilestones: { invalidate: vi.fn() },
      getLeadActivities: { invalidate: vi.fn() },
      getLeadsPipeline: { invalidate: vi.fn() },
    } }),
    agent: {
      getMyShowings: { useQuery: showingsQuery },
      getMyListings: { useQuery: inventoryQuery },
      getShowingListingOptions: {
        useQuery: () => ({
          data: [
            {
              id: 100,
              propertyId: 301,
              title: 'Sandton house',
              city: 'Sandton',
              address: 'Bridge Road',
            },
          ],
        }),
      },
      getLeadsPipeline: {
        useQuery: () => ({
          data: {
            new: [
              {
                id: 20,
                property: { id: 301 },
                name: 'Edward Test',
                email: 'test@example.invalid',
                phone: null,
              },
            ],
            contacted: [{ id: 23, name: 'Other home', property: { id: 302 } }],
            viewing: [],
            offer: [],
            closed: [],
          },
        }),
      },
      updateShowingStatus: { useMutation: () => ({ mutate: statusMutation, isPending: false }) },
      bookShowing: { useMutation: options => { bookingSuccess.mockImplementation(options.onSuccess); return { mutate: bookingMutation, isPending: false }; } },
    },
  },
}));
import { ShowingsCalendar } from './ShowingsCalendar';

const showing = {
  id: 7,
  listingId: 100,
  leadId: 20,
  scheduledAt: new Date(2026, 9, 15, 10).toISOString(),
  status: 'scheduled',
  notes: 'Local test',
  property: null,
  client: null,
};
const openDay = () =>
  fireEvent.click(screen.getByRole('button', { name: /15 October 2026, 1 viewing$/ }));

describe('showings calendar interaction', () => {
  it('opens the selected date directly from an overview appointment link', () => {
    render(<ShowingsCalendar initialDate={new Date(2026, 9, 15)} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Sandton house')).toBeInTheDocument();
    expect(within(dialog).getByText('Edward Test')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Complete', exact: true })).toBeEnabled();
  });
  it('opens the booking form from the overview add-appointment shortcut', () => {
    render(<ShowingsCalendar initialDate={new Date(2026, 9, 15)} initialBookingOpen />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Book Showing' })).toBeInTheDocument();
    expect(dialog.querySelector('input[type="datetime-local"]')).toHaveValue('2026-10-15T09:00');
    expect(bookingMutation).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 14, 10));
    inventoryQuery.mockReturnValue({ data: [] });
    showingsQuery.mockReturnValue({ data: [showing], isLoading: false, error: null });
  });
  afterEach(() => vi.useRealTimers());
  it('shows the linked property in its date and opens the day actions', () => {
    render(<ShowingsCalendar />);
    const date = screen.getByRole('button', { name: /15 October 2026, 1 viewing$/ });
    expect(within(date).getByText('Sandton house')).toBeInTheDocument();
    expect(within(date).getByText('Edward Test')).toBeInTheDocument();
    date.focus();
    expect(date).toHaveFocus();
    fireEvent.click(date);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Edward Test')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Complete', exact: true }));
    expect(statusMutation).toHaveBeenCalledWith({ showingId: 7, status: 'completed' });
  });
  it('uses the same property and visitor search for cells and the date popup', () => {
    render(<ShowingsCalendar />);
    fireEvent.change(screen.getByPlaceholderText('Search properties or visitors...'), {
      target: { value: 'missing' },
    });
    expect(
      screen.getByRole('button', { name: /15 October 2026, 0 viewings$/ }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Search properties or visitors...'), {
      target: { value: 'Edward' },
    });
    openDay();
    expect(within(screen.getByRole('dialog')).getByText('Sandton house')).toBeInTheDocument();
  });
  it('opens a blank booking for the selected date at 09:00 local time', () => {
    render(<ShowingsCalendar />);
    openDay();
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Book a viewing on this date',
      }),
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('input[type="datetime-local"]')).toHaveValue('2026-10-15T09:00');
    expect(
      within(dialog).getByPlaceholderText('Access notes, visitor context, or follow-up details'),
    ).toHaveValue('');
    expect(bookingMutation).not.toHaveBeenCalled();
  });
  it('keeps outcome actions off completed viewings', () => {
    showingsQuery.mockReturnValue({
      data: [{ ...showing, status: 'completed' }],
      isLoading: false,
      error: null,
    });
    render(<ShowingsCalendar />);
    openDay();
    expect(
      within(screen.getByRole('dialog')).queryByRole('button', { name: 'Complete', exact: true }),
    ).not.toBeInTheDocument();
  });
  it('keeps unresolved property bookings visible in a transaction scope with a route to all viewings', () => {
    showingsQuery.mockReturnValue({ data: [{ ...showing, propertyId: 909, listingId: null }], isLoading: false });
    render(<ShowingsCalendar transaction="rent" initialDate={new Date(2026, 9, 15)} />);
    expect(screen.getByText(/unclassified property and remain visible/i)).toBeInTheDocument();
    expect(screen.getAllByText('Property viewing').length).toBeGreaterThan(0);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Open all viewings' }));
    expect(navigate).toHaveBeenCalledWith('/agent/productivity?tab=showings');
  });
  it('opens the booked date without the retained transaction scope after success', () => {
    const input = { scheduledAt: '2026-10-20T10:00:00.000Z' };
    render(<ShowingsCalendar transaction="rent" initialDate={new Date(2026, 9, 15)} initialBookingOpen />);
    act(() => bookingSuccess({}, input));
    expect(navigate).toHaveBeenCalledWith('/agent/productivity?tab=calendar&date=2026-10-20');
  });
  it('renders week and day views, including empty dates', () => {
    render(<ShowingsCalendar />);
    fireEvent.click(screen.getByRole('button', { name: 'Week', exact: true }));
    expect(screen.getByRole('button', { name: /15 October 2026, 1 viewing$/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Day', exact: true }));
    expect(screen.getByText('No viewings for this date.')).toBeInTheDocument();
  });

  it('books only a matching lead and sends the authored listing ID and the client identity', () => {
    render(<ShowingsCalendar initialDate={new Date(2027, 9, 15)} initialBookingOpen />);
    fireEvent.change(screen.getByLabelText('Listing'), { target: { value: '100' } });
    expect(screen.queryByText(/Other home/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Link to a CRM lead/), { target: { value: '20' } });
    expect(screen.getByLabelText('Visitor name')).toHaveValue('Edward Test');
    fireEvent.click(screen.getByRole('button', { name: 'Save Showing' }));
    expect(bookingMutation).toHaveBeenCalledWith(
      expect.objectContaining({ leadId: 20, listingId: 100, visitorName: 'Edward Test' }),
    );
  });
});
