import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DriverRoster } from './DriverRoster';

describe('DriverRoster', () => {
  it('shows the class riders know, never the code', () => {
    render(<DriverRoster
      rows={[{ driver_id: 7, status: 'online', name: 'Priya R.', plate: 'TS••12', vehicle_type: 'hatchback', city: 'hyd' }]}
      error={null} selectedId={null} onPick={() => {}} />);
    expect(screen.getByText('TS••12 · Mini')).toBeTruthy();
    expect(screen.queryByText(/hatchback/i)).toBeNull();
  });
});
