import { describe, expect, it } from 'vitest';
import type { AdminAccess } from '@/lib/adminScope';
import { visibleGroups } from '@/components/console/navGroups';
import { commandsFor } from '@/lib/commands';
import { landingFor } from '@/lib/landing';
import { fuelWord, photoWord } from '@/lib/fleet';

const access = (permissions: string[]): AdminAccess => ({
  id: 1, email: 'a@example.test', full_name: 'A', is_superuser: false, is_break_glass: false, permissions, roles: [], scopes: [], access_model: 'scoped',
} as unknown as AdminAccess);
const hrefs = (a: AdminAccess) => visibleGroups(a).flatMap((g) => g.items.map((i) => i.href));

describe('the Fleet entry', () => {
  it('is hidden without fleet.read, even for a driver reader', () => {
    expect(hrefs(access(['driver.read']))).not.toContain('/ops/fleet');
    expect(commandsFor('fleet', access(['driver.read']))).toEqual([]);
  });

  it('shows under People with fleet.read, and in the command palette', () => {
    const a = access(['fleet.read']);
    expect(hrefs(a)).toContain('/ops/fleet');
    expect(visibleGroups(a).find((g) => g.items.some((i) => i.href === '/ops/fleet'))?.label).toBe('People');
    expect(commandsFor('fleet', a)[0]?.href).toBe('/ops/fleet');
  });
});

describe('a fleet partner', () => {
  const partner = { ...access(['fleet.cash_confirm', 'fleet.read']), fleet_owners: [{ id: 2, name: 'Rao Cabs' }] } as AdminAccess;

  it('sees only Fleet in the nav, lands on Fleet, and no other Ctrl K pages', () => {
    expect(hrefs(partner)).toEqual(['/ops/fleet']);
    expect(landingFor(partner)).toBe('/ops/fleet');
    expect(commandsFor('trips', partner)).toEqual([]);
    expect(commandsFor('fleet', partner)[0]?.href).toBe('/ops/fleet');
  });

  it('is not a partner when fleet_owners is empty', () => {
    expect(hrefs({ ...partner, fleet_owners: [] } as AdminAccess)).toContain('/ops/settings/security');
  });
});

describe('fleet words', () => {
  it('capitalises fuel types and photo labels', () => {
    expect(['petrol', 'diesel', 'cng', 'electric'].map(fuelWord)).toEqual(['Petrol', 'Diesel', 'CNG', 'Electric']);
    expect(['front', 'back', 'left', 'right', 'interior', 'odometer', 'damage'].map(photoWord)).toEqual(['Front', 'Back', 'Left', 'Right', 'Interior', 'Odometer', 'Damage']);
  });
});
