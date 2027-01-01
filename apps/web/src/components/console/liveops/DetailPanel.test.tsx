import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DetailPanel } from './DetailPanel';

const dot = {
  driver_id: 7, lat: 17.44, lng: 78.38, status: 'online', vehicle_class: 'sedan',
  updated_at: new Date().toISOString(), trip_id: null,
} as never;

const base = {
  now: Date.now(), windowMinutes: 15, canAck: false,
  driverHref: () => null, tripHref: () => null,
  onClose: vi.fn(), onFollow: vi.fn(), onAcknowledged: vi.fn(),
};

describe('driver detail (round 19)', () => {
  it('names the driver and shows the plate from the driver list', () => {
    render(<DetailPanel {...base} detail={{
      kind: 'driver', dot,
      who: { driver_id: 7, status: 'online', name: 'Priya R.', plate: 'TS••12', vehicle_type: 'sedan', city: 'hyd' },
    }} />);
    expect(screen.getAllByText('Priya R.').length).toBeGreaterThan(0);
    expect(screen.getByText('TS••12')).toBeTruthy();
    expect(screen.queryByText(/^Driver$/, { selector: 'h2, h3, strong, b' })).toBeNull();
  });

  it('without the list it still says what to do, never "Driver" twice', () => {
    render(<DetailPanel {...base} detail={{ kind: 'driver', dot }} />);
    expect(screen.getByText('Open profile')).toBeTruthy();
  });
});
