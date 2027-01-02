import { describe, expect, it } from 'vitest';
import { errorDetail } from './api';

// Round 22: the rider-session path dropped `can_sign_in_with_phone`, so the web phone step never offered
// "Sign in with this number" (found on QA). Both fetch paths now read the envelope through errorDetail.
describe('errorDetail', () => {
  it('keeps the sign-in offer for a number on another account', () => {
    expect(errorDetail({ code: 'AUTH_PHONE_TAKEN', can_sign_in_with_phone: true })).toEqual({ canSignInWithPhone: true });
    expect(errorDetail({ code: 'AUTH_PHONE_TAKEN', can_sign_in_with_phone: false })).toEqual({ canSignInWithPhone: false });
  });
  it('keeps the MFA setup and is null when there is nothing extra', () => {
    expect(errorDetail({ setup: { secret: 'x' } })).toEqual({ setup: { secret: 'x' } });
    expect(errorDetail({ code: 'X' })).toBeNull();
    expect(errorDetail(undefined)).toBeNull();
  });
});
