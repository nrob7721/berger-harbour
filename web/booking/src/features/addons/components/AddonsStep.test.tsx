import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { addons, apiState, details, server } from '@/testing/server';
import { currentState, filledState, renderWithBooking } from '@/testing/render';
import { AddonsStepInApp } from '@/testing/steps';
import { setSmallScreen } from '@/testing/screen-size';

const itemFor = (name: string) => screen.getByText(name).closest('li')!;
const quantityOf = (name: string) => within(itemFor(name)).getByLabelText(`Quantity of ${name}`);

describe('Add-ons step', () => {
  it('shows the remaining capacity and caps the quantity', async () => {
    renderWithBooking(<AddonsStepInApp />, filledState);
    expect(await screen.findByText('6 car spots remaining')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(within(itemFor('Car parking')).getByRole('checkbox'));
    const qty = quantityOf('Car parking');
    expect(qty).toHaveAttribute('max', '6');
    await user.clear(qty);
    await user.type(qty, '9');
    expect(currentState().addons['car-parking']).toBe(6);
    await user.tab();
    expect(qty).toHaveValue(6);
  });

  it('keeps the number field\'s ± buttons on a desktop screen, and it can still be cleared', async () => {
    renderWithBooking(<AddonsStepInApp />, filledState);
    const user = userEvent.setup();
    await screen.findByText('Ice');
    await user.click(within(itemFor('Ice')).getByRole('checkbox'));
    const qty = within(itemFor('Ice')).getByRole('spinbutton', { name: 'Quantity of Ice' });
    expect(qty).toHaveAttribute('type', 'number');
    expect(qty).toHaveAttribute('min', '1');
    expect(qty).toHaveAttribute('max', '99');
    await user.clear(qty);
    expect(qty).toHaveValue(null);
    await user.type(qty, '3');
    expect(currentState().addons.ice).toBe(3);
    await user.clear(qty);
    await user.tab();
    expect(qty).toHaveValue(1);
  });

  it('on a small screen the quantity is a numeric text field without ± buttons that can be cleared and any number typed, settling on blur', async () => {
    setSmallScreen(true);
    renderWithBooking(<AddonsStepInApp />, filledState);
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByTestId('booking-price')).toHaveTextContent('$4,060.00'));
    await user.click(within(itemFor('Ice')).getByRole('checkbox'));
    const qty = within(itemFor('Ice')).getByRole('textbox', { name: 'Quantity of Ice' });
    expect(qty).toHaveAttribute('inputmode', 'numeric');
    expect(qty).toHaveValue('1');

    await user.clear(qty);
    expect(qty).toHaveValue('');
    expect(screen.getByTestId('booking-price')).toHaveTextContent('$4,065.00'); // empty counts as 1
    await user.type(qty, '12');
    expect(qty).toHaveValue('12');
    expect(currentState().addons.ice).toBe(12);
    expect(screen.getByTestId('booking-price')).toHaveTextContent('$4,120.00');

    await user.clear(qty);
    await user.tab();
    expect(qty).toHaveValue('1');
    expect(currentState().addons.ice).toBe(1);

    await user.clear(qty);
    await user.type(qty, '0');
    expect(qty).toHaveValue('0');
    await user.tab();
    expect(qty).toHaveValue('1');

    await user.clear(qty);
    await user.type(qty, '150');
    await user.tab();
    expect(qty).toHaveValue('99');
  });

  it('always shows the remaining figure with the unit label', async () => {
    renderWithBooking(<AddonsStepInApp />, filledState);
    expect(await screen.findByText('6 car spots remaining')).toBeInTheDocument();
    expect(screen.queryByText(/available for your dates/)).not.toBeInTheDocument();
  });

  it('hides a capacity add-on when none remain', async () => {
    apiState.remaining = 0;
    renderWithBooking(<AddonsStepInApp />, { ...filledState, addons: { 'car-parking': 2 } });
    await screen.findByText('Ice');
    await waitFor(() => expect(screen.queryByText('Car parking')).not.toBeInTheDocument());
    await waitFor(() => expect(currentState().addons).toEqual({}));
  });

  it('fetches remaining capacity every time the step is shown', async () => {
    const first = renderWithBooking(<AddonsStepInApp />, filledState);
    await screen.findByText('6 car spots remaining');
    first.unmount();
    apiState.remaining = 3;
    renderWithBooking(<AddonsStepInApp />, filledState, first.client);
    expect(await screen.findByText('3 car spots remaining')).toBeInTheDocument();
    expect(apiState.calls.filter((c) => c.path.includes('/api/addons/car-parking/availability'))).toHaveLength(2);
  });

  it('updates the booking price as add-ons are ticked and quantities change', async () => {
    renderWithBooking(<AddonsStepInApp />, filledState);
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByTestId('booking-price')).toHaveTextContent('$4,060.00'));
    await user.click(within(itemFor('Outboard motor')).getByRole('checkbox'));
    expect(screen.getByTestId('booking-price')).toHaveTextContent('$4,155.00');
    await user.click(within(itemFor('Ice')).getByRole('checkbox'));
    fireEvent.change(quantityOf('Ice'), { target: { value: '4' } });
    expect(screen.getByTestId('booking-price')).toHaveTextContent('$4,175.00');
    expect(screen.queryByText('Excludes price-on-request add-ons')).not.toBeInTheDocument();
    await user.click(within(itemFor('Welcome hamper')).getByRole('checkbox'));
    expect(screen.getByText('Excludes price-on-request add-ons')).toBeInTheDocument();
    expect(within(itemFor('Welcome hamper')).getByText('Price on request')).toBeInTheDocument();
  });

  it('removes add-ons the newly selected boat does not offer', async () => {
    apiState.boatDetails['pacific-blue'] = details('pacific-blue', { addons: details('pacific-blue').addons.filter((a) => a.id !== 'outboard-motor') });
    renderWithBooking(<AddonsStepInApp />, { ...filledState, addons: { 'outboard-motor': 1, ice: 2 } });
    expect(await screen.findByText("Some add-ons you chose aren't offered on Pacific Blue and have been removed.")).toBeInTheDocument();
    expect(currentState().addons).toEqual({ ice: 2 });
  });

  it('saves the draft and moves on with Continue', async () => {
    let body: unknown;
    server.use(http.put('*/api/booking-drafts/:id', async ({ request }) => {
      body = await request.json();
      return new HttpResponse(null, { status: 204 });
    }));
    renderWithBooking(<AddonsStepInApp />, { ...filledState, addons: { ice: 2 } });
    const user = userEvent.setup();
    await screen.findByText('6 car spots remaining');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(currentState().step).toBe('summary'));
    expect(body).toMatchObject({ lastStepReached: 'Summary', addons: [{ addonId: 'ice', quantity: 2 }] });
  });

  it('shows the Booking price in the step action bar on a small screen, updating as add-ons are ticked', async () => {
    setSmallScreen(true);
    renderWithBooking(<AddonsStepInApp />, filledState);
    const bar = within(screen.getByTestId('step-action-bar'));
    await waitFor(() => expect(bar.getByTestId('booking-price')).toHaveTextContent('$4,060.00'));
    expect(screen.getAllByTestId('booking-price')).toHaveLength(1);
    expect(bar.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(bar.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
    await userEvent.setup().click(within(itemFor('Outboard motor')).getByRole('checkbox'));
    expect(bar.getByTestId('booking-price')).toHaveTextContent('$4,155.00');
  });

  it('separates the bar\'s Booking price from Back and Continue with a divider', async () => {
    setSmallScreen(true);
    renderWithBooking(<AddonsStepInApp />, filledState);
    const bar = screen.getByTestId('step-action-bar');
    const divider = await within(bar).findByTestId('booking-price-divider');
    const price = within(bar).getByTestId('booking-price');
    const back = within(bar).getByRole('button', { name: 'Back' });
    expect(price.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(divider.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('has no divider on a desktop screen', async () => {
    renderWithBooking(<AddonsStepInApp />, filledState);
    await screen.findByText('Ice');
    expect(screen.queryByTestId('booking-price-divider')).not.toBeInTheDocument();
  });

  it('shows each price with its unit: "each" with a quantity, "per booking" without, with or without a capacity', async () => {
    const fixed = { priceOnRequest: false, prices: { midweek: 40, weekend: 40, week: 60 }, capacityUnitLabel: null, description: null };
    apiState.boatDetails['pacific-blue'] = details('pacific-blue', {
      addons: [
        ...addons,
        { ...fixed, id: 'kayak', name: 'Kayak', quantityApplies: true, hasCapacity: true, capacityUnitLabel: 'kayaks' },
        { ...fixed, id: 'pizza-oven', name: 'Pizza oven', quantityApplies: false, hasCapacity: true, capacityUnitLabel: 'ovens' },
      ],
    });
    renderWithBooking(<AddonsStepInApp />, filledState);
    await screen.findByText('Kayak');
    expect(within(itemFor('Ice')).getByText('$5.00 each')).toBeInTheDocument();
    expect(within(itemFor('Kayak')).getByText('$40.00 each')).toBeInTheDocument();
    expect(within(itemFor('Outboard motor')).getByText('$95.00 per booking')).toBeInTheDocument();
    expect(within(itemFor('Pizza oven')).getByText('$40.00 per booking')).toBeInTheDocument();
    expect(within(itemFor('Welcome hamper')).getByText('Price on request')).toBeInTheDocument();
  });
});
