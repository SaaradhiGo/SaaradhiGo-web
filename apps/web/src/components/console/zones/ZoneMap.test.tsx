import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SVG_DRAG_MAX, ZoneMap } from './ZoneMap';
import type { Position } from '@/lib/zones';

const RING: Position[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
afterEach(() => cleanup());

describe('the outline without a map key', () => {
  it('moves a corner with the arrow keys and shows the credit', () => {
    const onDraftRing = vi.fn();
    render(<ZoneMap caption="c" zones={[]} draftRing={RING} onDraftRing={onDraftRing} credit="TIGER" />);
    fireEvent.keyDown(screen.getByLabelText(/Corner 2/), { key: 'ArrowRight' });
    const next = onDraftRing.mock.calls[0][0] as Position[];
    expect(next[1][0]).toBeGreaterThan(1);
    expect(next[0]).toEqual([0, 0]);
    expect(screen.getByText('TIGER')).toBeTruthy();
    expect(screen.getByText(/No map key is configured/)).toBeTruthy();
  });
  it('is view-only, and says why, for a long edge', () => {
    const long = Array.from({ length: SVG_DRAG_MAX + 1 }, (_, i) => [Math.cos(i / 20), Math.sin(i / 20)] as Position);
    render(<ZoneMap caption="c" zones={[]} draftRing={long} onDraftRing={vi.fn()} />);
    expect(screen.queryByLabelText(/Corner 2:/)).toBeNull();
    expect(screen.getByText(/view-only/)).toBeTruthy();
  });
});
