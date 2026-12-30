import { describe, expect, it } from 'vitest';
import { coversOf, draggableRing, groupAreas, impactFigures, radiusWord, specialKindWord, type AreaPreview } from './areaBuilder';
import type { Zone } from './zones';

const z = (id: number, zone_type: string, parent: number | null, metadata: Record<string, unknown> = {}) =>
  ({ id, zone_type, parent, metadata, city: 'Hyderabad' } as unknown as Zone);

describe('service area words and shapes', () => {
  it('puts special areas under their city, and leaves an orphan where it is', () => {
    const list = [z(2, 'subzone', 1), z(3, 'city', null), z(1, 'city', null), z(4, 'subzone', 99)];
    expect(groupAreas(list).map((x) => x.id)).toEqual([3, 1, 2, 4]);
  });
  it('names the kind and what an area covers', () => {
    expect(specialKindWord(z(1, 'subzone', 2, { special_kind: 'bus_stand' }))).toBe('Bus stand');
    expect(specialKindWord(z(1, 'subzone', 2))).toBe('Special area');
    expect(coversOf(z(1, 'city', null, { cities: ['Boise', { name: 'Kuna' }] }))).toBe('Boise, Kuna');
    expect(coversOf(z(1, 'city', null))).toBe('Hyderabad');
  });
  it('drags only one outline with no holes', () => {
    const ring = [[0, 0], [1, 0], [1, 1], [0, 0]] as [number, number][];
    expect(draggableRing({ type: 'Polygon', coordinates: [ring] })).toHaveLength(3);
    expect(draggableRing({ type: 'MultiPolygon', coordinates: [[ring], [ring]] })).toBeNull();
    expect(draggableRing({ type: 'Polygon', coordinates: [ring, ring] })).toBeNull();
  });
  it('leaves the drivers figure out for a special area', () => {
    const p: AreaPreview = { kind: 'special', trips_scanned: 5, trips_moved: 1, riders_affected: 1, transitions: [], cards: [], drivers_whose_city_would_change: null };
    expect(impactFigures(p).map((f) => f.label).join()).not.toMatch(/drivers/);
    expect(impactFigures({ ...p, kind: 'city', drivers_whose_city_would_change: 2 })[0].value).toBe(2);
    expect(radiusWord(200)).toBe('200 m');
    expect(radiusWord(2000)).toBe('2.0 km');
  });
});
