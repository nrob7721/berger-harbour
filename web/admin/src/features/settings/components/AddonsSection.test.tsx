import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { addons, api, server } from '@/testing/server';
import { renderAdmin } from '@/testing/render';
import { AddonDialog, AddonsSection } from './AddonsSection';

describe('Add-on settings', () => {
  it('price on request disables and clears the unit prices', async () => {
    renderAdmin(<AddonDialog addon={addons[0]} onClose={() => {}} />);
    expect(screen.getByLabelText('Mid-week price')).toHaveValue(5);
    await userEvent.setup().click(screen.getByLabelText('Price on request'));
    for (const label of ['Mid-week price', 'Weekend price', 'Week price']) {
      expect(screen.getByLabelText(label)).toBeDisabled();
      expect(screen.getByLabelText(label)).toHaveValue(null);
    }
  });

  it('an empty capacity disables and clears the unit label', async () => {
    renderAdmin(<AddonDialog addon={addons[2]} onClose={() => {}} />);
    expect(screen.getByLabelText('Capacity unit label')).toHaveValue('car spots');
    expect(screen.getByLabelText('Capacity unit label')).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Capacity'), { target: { value: '' } });
    expect(screen.getByLabelText('Capacity unit label')).toBeDisabled();
    expect(screen.getByLabelText('Capacity unit label')).toHaveValue('');
  });

  it('a capacity without a unit label shows "Required" and saves nothing', async () => {
    renderAdmin(<AddonDialog addon={addons[0]} onClose={() => {}} />);
    const user = userEvent.setup();
    fireEvent.change(screen.getByLabelText('Capacity'), { target: { value: '4' } });
    expect(screen.getByLabelText('Capacity unit label')).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Required')).toBeInTheDocument();
  });
});

describe('Add-on settings: the Miscellaneous add-on', () => {
  it('is listed last and read-only, with no edit, deactivate or move buttons', async () => {
    renderAdmin(<AddonsSection />);
    const note = await screen.findByText('Staff only. Added to bookings with a name and price typed per line.');
    const last = screen.getAllByRole('row').at(-1)!;
    expect(last).toContainElement(note);
    expect(last).toHaveTextContent(/^Miscellaneous/);
    expect(within(last).queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Move Car parking down' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Move Miscellaneous/ })).not.toBeInTheDocument();
  });

  it('is left out when the other add-ons are reordered', async () => {
    server.use(http.put('*/api/settings/addons/order', async ({ request }) => {
      const body = (await request.json()) as { addonIds: string[] };
      api.calls.push({ method: 'PUT', path: '/api/settings/addons/order', body });
      return HttpResponse.json([...body.addonIds.map((id) => addons.find((a) => a.id === id)!), addons[3]]);
    }));
    renderAdmin(<AddonsSection />);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Move Ice down' }));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'PUT')?.body).toEqual({ addonIds: ['hamper', 'ice', 'car'] }));
  });
});

