/**
 * The beta user pool's password rules (Cognito, checked 2026-12-14): at least
 * 8 characters, a lowercase letter and a number. Uppercase and symbols are
 * allowed but not required. Cognito checks them again on the server.
 */
export interface PasswordRule {
  id: 'length' | 'lower' | 'number'
  label: string
  ok: boolean
}

export function passwordRules(pw: string): PasswordRule[] {
  return [
    { id: 'length', label: 'At least 8 characters', ok: pw.length >= 8 },
    { id: 'lower', label: 'A lowercase letter', ok: /[a-z]/.test(pw) },
    { id: 'number', label: 'A number', ok: /[0-9]/.test(pw) },
  ]
}

export const meetsPasswordRules = (pw: string) => passwordRules(pw).every((r) => r.ok)

/** A plain sentence for what went wrong, from Cognito's error name. */
export function changePasswordError(err: unknown): string {
  const name = (err as { name?: string; __type?: string } | null)?.name ?? (err as { __type?: string } | null)?.__type ?? ''
  if (name.includes('NotAuthorized')) return 'Your current password is wrong.'
  if (name.includes('InvalidPassword')) return 'The new password doesn’t meet the rules below.'
  if (name.includes('LimitExceeded') || name.includes('TooManyRequests')) return 'Too many tries. Wait a few minutes and try again.'
  if (name.includes('Network') || (err as { message?: string } | null)?.message === 'Network Error') {
    return 'Couldn’t reach the server. Check your connection and try again.'
  }
  return 'Couldn’t change your password. Try again.'
}
