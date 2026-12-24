/**
 * 24 Dec (owner): a receipt opens from this site, streamed by the API through the session; no
 * storage (S3) link is ever fetched or opened.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openReceipt } from './area/rider';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('openReceipt', () => {
  it('fetches the PDF through the session and opens it from this site', async () => {
    const fetchMock = vi.fn(async () => new Response(new Blob(['%PDF-1.4'], { type: 'application/pdf' }), {
      status: 200, headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="R-1.pdf"' },
    }));
    vi.stubGlobal('fetch', fetchMock);
    const tab = { opener: {}, location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    URL.createObjectURL = vi.fn(() => 'blob:http://localhost/abc');
    URL.revokeObjectURL = vi.fn();

    await openReceipt(42);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.startsWith('/api/rider')).toBe(true);
    expect((init.headers as Record<string, string>)['x-sg-path']).toBe('/ride/trip/42/receipt/file/');
    expect(tab.location.href).toBe('blob:http://localhost/abc');
    expect(tab.opener).toBeNull();
    expect(JSON.stringify(fetchMock.mock.calls)).not.toMatch(/amazonaws|s3\./);
  });

  it('closes the tab and passes the server message on when the receipt is held', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ error: { code: 'RECEIPT_HELD', message: 'Your receipt will be available soon.' } }),
      { status: 409, headers: { 'Content-Type': 'application/json' } },
    )));
    const tab = { opener: {}, location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);

    await expect(openReceipt(42)).rejects.toMatchObject({ status: 409, message: 'Your receipt will be available soon.' });
    expect(tab.close).toHaveBeenCalled();
  });
});
