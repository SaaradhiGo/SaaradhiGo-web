/**
 * 24 Dec (owner): profile and handover photos come through the signed-in API, never a storage link.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { apiPathOf, useApiImage } from './useApiImage';
import { openPhoto } from './fleet';

// The console session is refused off a console page.
beforeEach(() => window.history.pushState({}, '', '/ops/fleet/drivers'));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const png = () => new Response(new Blob(['\x89PNG'], { type: 'image/png' }), { status: 200, headers: { 'Content-Type': 'image/png' } });

function Face({ src }: { src: string | null }) {
  const url = useApiImage(src, 'staff');
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="face" /> : <span>initials</span>;
}

describe('apiPathOf', () => {
  it('turns the backend path, relative or absolute, into the session path', () => {
    expect(apiPathOf('/api/v1/auth/users/7/avatar/?v=ab')).toBe('/auth/users/7/avatar/?v=ab');
    expect(apiPathOf('https://api.qa.example/api/v1/auth/users/7/avatar/?v=ab')).toBe('/auth/users/7/avatar/?v=ab');
  });

  it('refuses anything that is not our API (a storage link, nothing)', () => {
    expect(apiPathOf('https://bucket.s3.ap-south-1.amazonaws.com/avatars/x.png?X-Amz-Signature=1')).toBeNull();
    expect(apiPathOf(null)).toBeNull();
    expect(apiPathOf('')).toBeNull();
  });
});

describe('useApiImage', () => {
  it('fetches through the session, shows a blob: URL and revokes it on unmount', async () => {
    const fetchMock = vi.fn(async () => png());
    vi.stubGlobal('fetch', fetchMock);
    URL.createObjectURL = vi.fn(() => 'blob:http://localhost/face');
    URL.revokeObjectURL = vi.fn();

    const view = render(<Face src="/api/v1/auth/users/7/avatar/?v=ab" />);
    await waitFor(() => expect(screen.getByAltText('face').getAttribute('src')).toBe('blob:http://localhost/face'));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.startsWith('/api/staff')).toBe(true);
    expect((init.headers as Record<string, string>)['x-sg-path']).toBe('/auth/users/7/avatar/?v=ab');
    view.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/face');
  });

  it('keeps the initials when the photo is refused and fetches nothing without one', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { code: 'NOT_FOUND' } }), { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<Face src="/api/v1/auth/users/8/avatar/?v=cd" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByText('initials')).toBeTruthy();

    fetchMock.mockClear();
    render(<Face src={null} />);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('openPhoto', () => {
  it('opens a handover photo from the bytes the API streams', async () => {
    const fetchMock = vi.fn(async () => png());
    vi.stubGlobal('fetch', fetchMock);
    const tab = { opener: {}, location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    URL.createObjectURL = vi.fn(() => 'blob:http://localhost/photo');
    URL.revokeObjectURL = vi.fn();

    await openPhoto(5);

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)['x-sg-path']).toBe('/fleet/photos/5/file/');
    expect(tab.location.href).toBe('blob:http://localhost/photo');
    expect(JSON.stringify(fetchMock.mock.calls)).not.toMatch(/amazonaws|s3\./);
  });
});
