import { afterEach, describe, expect, it, vi } from 'vitest';
import { pollWhileVisible } from './visiblePoll';

function setVisibility(v: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => { vi.useRealTimers(); setVisibility('visible'); });

describe('pollWhileVisible (30 Nov)', () => {
  it('polls while in view, stops while hidden, and fetches at once when shown again', () => {
    vi.useFakeTimers();
    const load = vi.fn();
    const stop = pollWhileVisible(load, 1000);
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3000);
    expect(load).toHaveBeenCalledTimes(4);
    setVisibility('hidden');
    vi.advanceTimersByTime(60_000);
    expect(load).toHaveBeenCalledTimes(4);
    setVisibility('visible');
    expect(load).toHaveBeenCalledTimes(5);
    vi.advanceTimersByTime(1000);
    expect(load).toHaveBeenCalledTimes(6);
    stop();
    vi.advanceTimersByTime(5000);
    expect(load).toHaveBeenCalledTimes(6);
  });
});
