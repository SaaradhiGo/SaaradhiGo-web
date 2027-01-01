import { describe, expect, it } from 'vitest';

import { rosterLabel } from '@/lib/liveOps';
import { classWord } from '@/lib/pricingWords';
import { vehicleGroupWord } from '@/lib/reports';

describe('rider-facing vehicle names', () => {
  it.each([
    ['auto', 'Auto'], ['auto_rickshaw', 'Auto'], ['hatchback', 'Mini'], ['sedan', 'Sedan'], ['sedan_ac', 'Sedan'],
    ['suv', 'SUV'], ['bike', 'Bike'], ['standard', 'Standard'], ['xl', 'XL'], ['HATCHBACK', 'Mini'],
    ['e_rickshaw', 'E Rickshaw'],
  ])('%s reads %s', (code, name) => expect(classWord(code)).toBe(name));

  it('names the class on a map marker and in a report', () => {
    const row = { driver_id: 1, status: null, name: 'Priya K.', plate: 'TS09', vehicle_type: 'hatchback', city: null };
    expect(rosterLabel(row, 'On a trip')).toBe('Priya K. · TS09 · Mini · On a trip');
    expect(rosterLabel({ ...row, vehicle_type: '' }, 'Online')).toBe('Priya K. · TS09 · Online');
    expect(vehicleGroupWord('unattributed')).toBe('Not vehicle-specific');
    expect(vehicleGroupWord('hatchback')).toBe('Mini');
  });
});
