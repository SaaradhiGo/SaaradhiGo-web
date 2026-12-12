import { describe, expect, it } from 'vitest';
import type { AdminAccess } from '@/lib/adminScope';
import { visibleGroups } from '@/components/console/navGroups';
import { commandsFor } from '@/lib/commands';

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
