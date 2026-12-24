import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocViewer } from './DocViewer';

const render1 = vi.fn(() => ({ promise: Promise.resolve() }));
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 2,
      getPage: async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }), render: render1 }),
      destroy: async () => undefined,
    }),
  }),
}));

afterEach(cleanup);
HTMLCanvasElement.prototype.getContext = (() => ({})) as unknown as typeof HTMLCanvasElement.prototype.getContext;

describe('DocViewer', () => {
  it('fits an image and zooms from fit, with reset', () => {
    render(<DocViewer source={{ url: 'blob:console/licence', pdf: false }} label="Licence (front)" />);
    const img = screen.getByAltText('Licence (front)') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('blob:console/licence');
    expect(img.style.width).toBe('100%');
    expect((screen.getByRole('button', { name: 'Zoom out' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(img.style.width).toBe('150%');
    expect(screen.getByText('150%')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('group', { name: /Licence \(front\)/ }), { key: '+' });
    expect(img.style.width).toBe('200%');
    fireEvent.click(screen.getByRole('button', { name: 'Fit' }));
    expect(img.style.width).toBe('100%');
  });

  it('stops zooming at the limit', () => {
    render(<DocViewer source={{ url: 'blob:x', pdf: false }} label="Doc" />);
    for (let i = 0; i < 10; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByText('400%')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Zoom in' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('renders a PDF page by page from the blob, never a url', async () => {
    const { container } = render(<DocViewer source={{ url: 'blob:console/pdf', pdf: true, blob: new Blob(['%PDF'], { type: 'application/pdf' }) }} label="Insurance" />);
    expect(await screen.findByText('Page 1 of 2')).toBeTruthy();
    expect(screen.getByText('Page 2 of 2')).toBeTruthy();
    expect(screen.getByText('2 pages')).toBeTruthy();
    expect(container.querySelectorAll('canvas')).toHaveLength(2);
    expect(container.querySelector('iframe')).toBeNull();
    await waitFor(() => expect(render1).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(render1).toHaveBeenCalledTimes(4));
  });

  it('says so when the file cannot be shown', async () => {
    render(<DocViewer source={{ url: 'blob:console/pdf', pdf: true }} label="Insurance" />);
    expect((await screen.findByRole('alert')).textContent).toContain('cannot be shown');
  });
});
