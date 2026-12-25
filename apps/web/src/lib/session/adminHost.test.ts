import { describe, expect, it } from 'vitest';
import { adminHostDecision, isRoutedPath } from './adminHost';

describe('admin.saaradhigo.com (20 Nov)', () => {
  it('opens the console at the root and keeps console, BFF and asset paths', () => {
    expect(adminHostDecision('admin.saaradhigo.com', '/', '')).toEqual({ kind: 'redirect', to: '/ops' });
    expect(adminHostDecision('admin.saaradhigo.com', '/login', '?next=/ops')).toEqual({ kind: 'redirect', to: '/ops/login?next=/ops' });
    expect(adminHostDecision('admin.saaradhigo.com', '/ops/login', '')).toEqual({ kind: 'next' });
    expect(adminHostDecision('admin.saaradhigo.com', '/api/staff', '?to=/auth/admin/login/')).toEqual({ kind: 'next' });
    expect(adminHostDecision('admin.saaradhigo.com', '/brand/emblem-gold.svg', '')).toEqual({ kind: 'next' });
  });

  it('sends public pages to www', () => {
    expect(adminHostDecision('admin.saaradhigo.com', '/privacy', '')).toEqual({ kind: 'redirect', to: 'https://www.saaradhigo.com/privacy' });
    expect(adminHostDecision('ADMIN.saaradhigo.com:443', '/ride', '?d=1')).toEqual({ kind: 'redirect', to: 'https://www.saaradhigo.com/ride?d=1' });
  });

  it('treats the admin host of every environment as the console (10 Dec)', () => {
    expect(adminHostDecision('admin.qa.saaradhigo.com', '/', '')).toEqual({ kind: 'redirect', to: '/ops' });
    expect(adminHostDecision('admin.us.saaradhigo.com', '/', '')).toEqual({ kind: 'redirect', to: '/ops' });
    expect(adminHostDecision('admin.qa.saaradhigo.com', '/ops/live', '')).toEqual({ kind: 'next' });
    expect(adminHostDecision('admin.qa.saaradhigo.com', '/privacy', '')).toEqual({ kind: 'redirect', to: 'https://www.qa.saaradhigo.com/privacy' });
    expect(adminHostDecision('admin.us.saaradhigo.com', '/privacy', '')).toEqual({ kind: 'redirect', to: 'https://www.us.saaradhigo.com/privacy' });
    // Round 17: saaradhigo.in was never ours.
    expect(adminHostDecision('admin.saaradhigo.in', '/', '')).toBeNull();
    expect(adminHostDecision('admin.qa.saaradhigo.com', '/safety-ops/incidents/14', '')).toEqual({ kind: 'redirect', to: '/ops/safety-ops/incidents/14' });
    expect(adminHostDecision('admin.saaradhigo.com', '/live-ops', '?city=HYD')).toEqual({ kind: 'redirect', to: '/ops/live-ops?city=HYD' });
    expect(adminHostDecision('admin.example.com', '/', '')).toBeNull();
    expect(adminHostDecision('admin.saaradhigo.com.evil.io', '/', '')).toBeNull();
  });

  it('leaves every other host to the area routing', () => {
    expect(adminHostDecision('www.saaradhigo.com', '/', '')).toBeNull();
    expect(adminHostDecision(null, '/ops', '')).toBeNull();
  });

  it('routes only the paths the old matcher listed', () => {
    for (const p of ['/ride', '/ride/choose', '/driver/sign-in', '/sign-in', '/account', '/login', '/zones/x']) expect(isRoutedPath(p)).toBe(true);
    for (const p of ['/', '/privacy', '/ops', '/ops/login', '/safety', '/rides']) expect(isRoutedPath(p)).toBe(false);
  });
});
