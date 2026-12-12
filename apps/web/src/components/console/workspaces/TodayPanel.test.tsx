import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TodayPanel, type TodayPayload } from './TodayPanel';

const base: TodayPayload = {
  generated_at: '2026-11-22T10:00:00Z', refresh: 'Updated every minute', money: true, all_clear: false,
  countries: [
    { code: 'IN', name: 'India', currency: 'INR', requests: 12, completed: 9, completion_rate: 75, sos_open: 1,
      payouts_waiting: 2, payouts_waiting_minor: 100000, revenue_minor: 210000, live_cities: 1 },
    { code: 'US', name: 'United States', currency: 'USD', requests: 0, completed: 0, completion_rate: null, sos_open: 0,
      payouts_waiting: 0, payouts_waiting_minor: 0, revenue_minor: 0, live_cities: 1 },
  ],
  cities: [{
    code: 'IN-TG-HYD', name: 'Hyderabad', country: 'IN', timezone: 'Asia/Kolkata', waiting: 3, drivers_online: 4,
    drivers_link: '/ops/drivers?status=online&scope=IN-TG-HYD',
    actions: [
      { key: 'sos', label: 'Open SOS', count: 1, link: '/ops/safety-ops?scope=IN-TG-HYD', urgent: true },
      { key: 'payouts', label: 'Payouts waiting', count: 2, link: '/ops/finance/payouts?status=pending&scope=IN-TG-HYD' },
      { key: 'kyc', label: 'KYC waiting', count: 0, link: '/ops/kyc?scope=IN-TG-HYD' },
    ],
  }],
};

describe('Today (22 Nov)', () => {
  afterEach(cleanup);
  it('shows one tile per country, each in its own currency, and opens it', () => {
    const open = vi.fn();
    render(<TodayPanel data={base} onOpenCountry={open} />);
    expect(screen.getByRole('button', { name: 'Open India' }).textContent).toContain('₹');
    expect(screen.getByRole('button', { name: 'Open United States' }).textContent).toContain('$');
    fireEvent.click(screen.getByRole('button', { name: 'Open India' }));
    expect(open).toHaveBeenCalledWith('IN');
  });

  it('lists only what waits in a live city, each linking to its list; a zero is not shown', () => {
    render(<TodayPanel data={base} onOpenCountry={() => undefined} />);
    expect(screen.getByRole('link', { name: /1 Open SOS/ }).getAttribute('href')).toBe('/ops/safety-ops?scope=IN-TG-HYD');
    expect(screen.getByRole('link', { name: /2 Payouts waiting/ })).toBeTruthy();
    expect(screen.queryByText(/KYC waiting/)).toBeNull();
  });

  it('is one line when nothing waits anywhere', () => {
    const clear = { ...base, all_clear: true, cities: [{ ...base.cities[0], waiting: 0, actions: [] }] };
    render(<TodayPanel data={clear} onOpenCountry={() => undefined} />);
    expect(screen.getByRole('status').textContent).toMatch(/All clear\. Nothing waits in Hyderabad · 4 drivers online/);
  });

  it('a single-country view has no country tiles', () => {
    render(<TodayPanel data={{ ...base, countries: [base.countries[0]] }} onOpenCountry={() => undefined} />);
    expect(screen.queryByRole('button', { name: /Open India/ })).toBeNull();
  });
});

describe('Today, countries run elsewhere (Phase 3)', () => {
  afterEach(cleanup);
  const us = base.countries[1];
  const withUs = (over: object) => ({ ...base, countries: [base.countries[0], { ...us, ...over }] });

  const remote = { remote: true, admin: 'https://admin.saaradhigo.com', requests: 40, completed: 31,
    completion_rate: 78, sos_open: 2, payouts_waiting: 3, payouts_waiting_minor: 90000, revenue_minor: 1234500 };

  it('11 Dec: a remote tile shows the same figures as a local one, and links to its console', () => {
    render(<TodayPanel data={withUs(remote)} onOpenCountry={() => undefined} />);
    const t = screen.getByRole('group', { name: 'United States' });
    for (const label of ['Requests', 'Completed', 'Open SOS', 'Payouts waiting', 'Revenue']) expect(t.textContent).toContain(label);
    expect(t.textContent).toContain('USD · today, local time');
    expect(t.textContent).toContain('31 · 78%');
    expect(t.textContent).toContain('$12,345');
    const a = screen.getByRole('link', { name: 'Open US console' });
    expect(a.getAttribute('href')).toBe('https://admin.saaradhigo.com/');
    expect(a.getAttribute('target')).toBe('_blank');
  });

  it('11 Dec: open SOS on a remote tile is red and links to that country\'s Safety page', () => {
    render(<TodayPanel data={withUs(remote)} onOpenCountry={() => undefined} />);
    const sos = screen.getByRole('link', { name: '2 open SOS in United States' });
    expect(sos.getAttribute('href')).toBe('https://admin.saaradhigo.com/ops/safety-ops');
    expect(sos.className).toContain('ops-text--critical');
  });

  it('no open SOS is not a link; no finance access hides money as on a local tile', () => {
    render(<TodayPanel data={withUs({ ...remote, sos_open: 0, revenue_minor: null, payouts_waiting_minor: null })} onOpenCountry={() => undefined} />);
    expect(screen.queryByRole('link', { name: /open SOS/ })).toBeNull();
    const t = screen.getByRole('group', { name: 'United States' });
    expect(t.textContent).not.toContain('Revenue');
    expect(t.textContent).not.toContain('$0');
  });

  it('11 Dec: a country never seen launched is hidden unless "Show not launched" is on', () => {
    const canada = { ...us, code: 'CA', name: 'Canada', remote: true, unavailable: true, live_cities: null };
    const data = { ...base, countries: [base.countries[0], { ...us, ...remote }, canada] };
    render(<TodayPanel data={data} onOpenCountry={() => undefined} />);
    expect(screen.queryByText('Canada')).toBeNull();
    cleanup();
    window.localStorage.setItem('sg.console.showNotLaunched', '1');
    try {
      render(<TodayPanel data={data} onOpenCountry={() => undefined} />);
      expect(screen.getByRole('group', { name: 'Canada unavailable' })).toBeTruthy();
    } finally { window.localStorage.removeItem('sg.console.showNotLaunched'); }
  });

  it('a launched country that is down still shows as Unavailable', () => {
    render(<TodayPanel data={withUs({ remote: true, unavailable: true, admin: 'https://admin.saaradhigo.com', live_cities: 1 })} onOpenCountry={() => undefined} />);
    expect(screen.getByRole('group', { name: 'United States unavailable' })).toBeTruthy();
  });

  it('a remote tile with a foreign admin host is not linked', () => {
    render(<TodayPanel data={withUs({ remote: true, admin: 'https://evil.example/ops' })} onOpenCountry={() => undefined} />);
    expect(screen.queryByRole('link', { name: 'Open US console' })).toBeNull();
  });

  it('an unavailable tile shows the name and Unavailable, no numbers', () => {
    render(<TodayPanel data={withUs({ remote: true, unavailable: true, admin: 'https://admin.saaradhigo.com/ops', requests: 0, revenue_minor: null, live_cities: 1 })} onOpenCountry={() => undefined} />);
    const t = screen.getByRole('group', { name: 'United States unavailable' });
    expect(t.textContent).toContain('Unavailable');
    expect(t.textContent).not.toMatch(/\d|\$/);
  });
});
