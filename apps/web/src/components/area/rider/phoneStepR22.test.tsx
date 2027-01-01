/**
 * Round 22 (owner): web booking after email sign-in. The mobile step shows the server's reason
 * (never a test-number note), and when the rider's number has its own account it offers to sign in
 * with that number: no dead end.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { ApiError } from '@/lib/api';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/ride/choose',
  useRouter: () => ({ replace: vi.fn(), push, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
const sendPublicOtp = vi.fn(async () => ({}));
const clearRiderTokens = vi.fn();
vi.mock('@/lib/publicAuth', async (orig) => ({
  ...(await orig<object>()),
  sendPublicOtp: (...a: unknown[]) => sendPublicOtp(...(a as [])),
  clearRiderTokens: () => clearRiderTokens(),
}));
const changePhone = vi.fn();
vi.mock('@/lib/area/rider', async (orig) => ({ ...(await orig<object>()), changePhone: (...a: unknown[]) => changePhone(...a) }));

afterEach(() => { cleanup(); push.mockReset(); sendPublicOtp.mockReset(); changePhone.mockReset(); clearRiderTokens.mockReset(); });

async function enterNumberAndCode() {
  const { PhoneStep } = await import('./PhoneStep');
  render(<LocaleProvider><PhoneStep country="IN" onDone={vi.fn()} onClose={vi.fn()} /></LocaleProvider>);
  fireEvent.change(screen.getByTestId('phone-input'), { target: { value: '9876543210' } });
  await act(async () => { fireEvent.submit(screen.getByTestId('phone-step')); });
  fireEvent.change(screen.getByTestId('code-input'), { target: { value: '123456' } });
  await act(async () => { fireEvent.submit(screen.getByTestId('phone-step')); });
}

describe('the mobile step after email sign-in', () => {
  it('offers to sign in with a number that has its own account', async () => {
    sendPublicOtp.mockResolvedValue({});
    changePhone.mockRejectedValue(new ApiError(400, 'AUTH_PHONE_TAKEN',
      'This number already has its own SaaradhiGo account. Sign in with this number to book with it, or use another number.',
      true, 'phone_number', { canSignInWithPhone: true }));
    await enterNumberAndCode();
    expect(screen.getByText(/already has its own SaaradhiGo account/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('phone-step-sign-in'));
    expect(clearRiderTokens).toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith('/sign-in?next=%2Fride');
  });

  it("shows the server's reason when it cannot text the number", async () => {
    sendPublicOtp.mockRejectedValue(new ApiError(403, 'SMS_NOT_AVAILABLE',
      "Codes by text aren't available for US numbers yet. Sign in with your email and password.", true, 'phone_number'));
    const { PhoneStep } = await import('./PhoneStep');
    render(<LocaleProvider><PhoneStep country="US" onDone={vi.fn()} onClose={vi.fn()} /></LocaleProvider>);
    fireEvent.change(screen.getByTestId('phone-input'), { target: { value: '2125550100' } });
    await act(async () => { fireEvent.submit(screen.getByTestId('phone-step')); });
    expect(screen.getByText(/aren't available for US numbers yet/)).toBeTruthy();
    expect(screen.queryByText(/test number/)).toBeNull();
    expect(screen.queryByTestId('phone-step-sign-in')).toBeNull();
  });
});
