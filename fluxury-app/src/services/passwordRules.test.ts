import { describe, it, expect } from 'vitest'
import { passwordRules, meetsPasswordRules, changePasswordError } from './passwordRules'

describe('password rules (the beta user pool)', () => {
  it('needs 8 characters, a lowercase letter and a number', () => {
    expect(meetsPasswordRules('beats2026')).toBe(true)
    expect(meetsPasswordRules('beats26')).toBe(false) // 7 characters
    expect(meetsPasswordRules('BEATS2026')).toBe(false) // no lowercase
    expect(meetsPasswordRules('beatsbeats')).toBe(false) // no number
  })

  it('says which rule is missing', () => {
    expect(passwordRules('abc').map((r) => [r.id, r.ok])).toEqual([['length', false], ['lower', true], ['number', false]])
  })
})

describe('change-password errors in plain words', () => {
  it('maps Cognito error names', () => {
    expect(changePasswordError({ name: 'NotAuthorizedException' })).toBe('Your current password is wrong.')
    expect(changePasswordError({ name: 'InvalidPasswordException' })).toMatch(/rules/)
    expect(changePasswordError({ name: 'LimitExceededException' })).toMatch(/Too many tries/)
    expect(changePasswordError({ message: 'Network Error' })).toMatch(/connection/)
    expect(changePasswordError(new Error('?'))).toBe('Couldn’t change your password. Try again.')
  })
})
