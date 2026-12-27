import { z } from 'zod';

const digits = (v: string) => v.replace(/\D/g, '');

/** An Indian mobile number, or an international one written with a country code. */
export const phoneSchema = z
  .string()
  .trim()
  .max(30)
  .refine((v) => {
    if (!/^\+?[\d\s().-]+$/.test(v)) return false;
    const d = digits(v);
    if (v.startsWith('+') && !d.startsWith('91')) return d.length >= 8 && d.length <= 15;
    return /^(?:91|0)?[6-9]\d{9}$/.test(d);
  }, 'Enter a valid 10-digit mobile number');

export const PINCODE_MESSAGE = 'Enter a valid 6-digit pincode';

/** Indian addresses need a real pincode; others only need something filled in. */
export function isPostalCode(postalCode: string, country: string | undefined): boolean {
  if ((country ?? 'India').trim().toLowerCase() !== 'india') return true;
  return /^[1-9]\d{5}$/.test(postalCode.replace(/\s/g, ''));
}

// The first guesses of anyone trying to break in. Digits before or after them
// ("password123") do not help, so those are compared without the digits.
const COMMON_PASSWORDS = new Set([
  'password', 'passwort', 'passw0rd', 'p@ssword', 'p@ssw0rd', 'qwertyuiop', 'qwerty', 'qwertyui', 'asdfghjkl', 'zxcvbnm',
  'letmein', 'welcome', 'iloveyou', 'admin', 'administrator', 'sunshine', 'princess', 'football', 'baseball',
  'superman', 'computer', 'whatever', 'trustno', 'abcdefgh', 'abcdefg', 'abcd', 'abc', 'india', 'dzone', 'dreammoto',
]);

export function isCommonPassword(value: string): boolean {
  const v = value.toLowerCase();
  if (/^\d+$/.test(v) && ('01234567890123456789'.includes(v) || '98765432109876543210'.includes(v))) return true;
  return COMMON_PASSWORDS.has(v) || COMMON_PASSWORDS.has(v.replace(/^\d+|\d+$/g, ''));
}

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long')
  .refine((v) => new Set(v).size >= 4, 'Choose a password that is harder to guess')
  .refine((v) => !isCommonPassword(v), 'This password is too common. Choose one that is harder to guess');

/** zod's own wording ("Required", "Invalid input"), which means little to a shopper. */
const BUILT_IN = /^(Required|Invalid|Expected|String must|Number must|Array must|Unrecognized)/;

/** The first message we wrote ourselves for what is wrong, else `fallback`. */
export function issueMessage(error: z.ZodError, fallback: string): string {
  const own = error.issues.find((i) => !BUILT_IN.test(i.message));
  return own?.message ?? fallback;
}
