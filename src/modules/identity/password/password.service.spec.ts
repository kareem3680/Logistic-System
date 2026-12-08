import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { double, oid, record } from '../../../../test/support/unit.js';
import type { Env } from '../../../config/env.js';
import type { EmailService } from '../../../shared/email/email.service.js';
import { BcryptPasswordHasher } from '../auth/password-hasher.js';
import { TokenService } from '../auth/token.service.js';
import type { User } from '../entities/user.schema.js';
import { UsersRepository } from '../users/repository/users.repository.js';
import { PasswordService } from './password.service.js';

type ResetState = NonNullable<
  Awaited<ReturnType<UsersRepository['findWithResetState']>>
>;
const MINUTE = 60_000;

describe('PasswordService', () => {
  let users: ReturnType<typeof double<UsersRepository>>;
  let hasher: ReturnType<typeof double<BcryptPasswordHasher>>;
  let tokens: ReturnType<typeof double<TokenService>>;
  let email: ReturnType<typeof double<EmailService>>;
  let service: PasswordService;
  let state: ResetState;

  beforeEach(() => {
    state = record<ResetState>({
      _id: oid(),
      email: 'u@x.test',
      name: 'U',
      active: true,
      resetCodeRequests: [],
    });
    users = double<UsersRepository>({
      findWithResetState: vi.fn(async () => state),
      saveResetCode: vi.fn(async (_id, saved) => {
        state = record<ResetState>({
          ...state,
          ...saved,
          passwordResetAttempts: 0,
        });
      }),
      clearResetCode: vi.fn(async () => undefined),
      setResetAttempts: vi.fn(async () => undefined),
      markResetVerified: vi.fn(async () => undefined),
      setPassword: vi.fn(async () =>
        record<User>({ _id: state._id, email: 'u@x.test' }),
      ),
    });
    hasher = double<BcryptPasswordHasher>({ verify: vi.fn(async () => true) });
    tokens = double<TokenService>({ issue: vi.fn(async () => 'jwt') });
    email = double<EmailService>({ send: vi.fn(async () => undefined) });
    const config = double<ConfigService<Env, true>>({
      get: vi.fn(() => 'unit-test-secret') as never,
    });
    service = new PasswordService(users, hasher, tokens, email, config);
  });

  const sentCode = () =>
    /reset code is (\d{6})/.exec(
      String(email.send.mock.calls.at(-1)?.[2]),
    )?.[1] ?? '';

  it('stores only a keyed digest of the code and emails the code itself', async () => {
    await service.sendResetCode('u@x.test', false);
    const code = sentCode();
    expect(code).toMatch(/^\d{6}$/);
    expect(state.passwordResetCode).toMatch(/^[a-f\d]{64}$/);
    expect(state.passwordResetCode).not.toContain(code);
  });

  it('says nothing and sends nothing for unknown or deactivated accounts', async () => {
    users.findWithResetState = vi.fn(async () => null);
    await service.sendResetCode('x@x.test', false);
    users.findWithResetState = vi.fn(async () =>
      record<ResetState>({ ...state, active: false }),
    );
    await service.sendResetCode('u@x.test', false);
    expect(email.send).not.toHaveBeenCalled();
  });

  it('keeps the resend cooldown and the hourly cap', async () => {
    state = record<ResetState>({
      ...state,
      lastResetCodeSentAt: new Date(Date.now() - MINUTE),
    });
    await service.sendResetCode('u@x.test', true);
    const now = Date.now();
    state = record<ResetState>({
      ...state,
      lastResetCodeSentAt: new Date(now - 10 * MINUTE),
      resetCodeRequests: [1, 2, 3, 4, 5].map((i) => new Date(now - i * MINUTE)),
    });
    await service.sendResetCode('u@x.test', true);
    expect(email.send).not.toHaveBeenCalled();
  });

  it('forgets the code when the email cannot be sent', async () => {
    email.send = vi.fn(async () => {
      throw new Error('provider down');
    });
    await service.sendResetCode('u@x.test', false);
    expect(users.clearResetCode).toHaveBeenCalledWith(state._id);
  });

  it('verifies the right code, counts wrong guesses, and spends the code on the fifth', async () => {
    await service.sendResetCode('u@x.test', false);
    const code = sentCode();
    const wrong = code === '123456' ? '654321' : '123456';
    await expect(
      service.verifyResetCode('u@x.test', wrong),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(users.setResetAttempts).toHaveBeenCalledWith(state._id, 1);

    state = record<ResetState>({ ...state, passwordResetAttempts: 4 });
    await expect(
      service.verifyResetCode('u@x.test', wrong),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(users.clearResetCode).toHaveBeenCalled();

    state = record<ResetState>({ ...state, passwordResetAttempts: 0 });
    await service.verifyResetCode('u@x.test', code);
    expect(users.markResetVerified).toHaveBeenCalledWith(state._id);
  });

  it('an expired code is refused', async () => {
    await service.sendResetCode('u@x.test', false);
    const code = sentCode();
    state = record<ResetState>({
      ...state,
      passwordResetCodeExpiresAt: new Date(Date.now() - 1),
    });
    await expect(
      service.verifyResetCode('u@x.test', code),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('resets only after verification, revoking earlier tokens', async () => {
    await expect(
      service.resetPassword('u@x.test', 'New12345'),
    ).rejects.toBeInstanceOf(BadRequestException);
    state = record<ResetState>({
      ...state,
      passwordResetCodeVerified: true,
      passwordResetCodeExpiresAt: new Date(Date.now() + MINUTE),
    });
    await expect(service.resetPassword('u@x.test', 'New12345')).resolves.toBe(
      'jwt',
    );
    expect(users.setPassword).toHaveBeenCalledWith(
      String(state._id),
      'New12345',
      {
        changedAt: expect.any(Date),
        clearReset: true,
      },
    );
  });

  it('updatePassword needs the current password', async () => {
    users.findPasswordHash = vi.fn(async () =>
      record<User>({ _id: state._id, password: 'hash' }),
    );
    hasher.verify = vi.fn(async () => false);
    await expect(
      service.updatePassword('id', 'bad', 'New12345'),
    ).rejects.toBeInstanceOf(BadRequestException);
    hasher.verify = vi.fn(async () => true);
    await expect(
      service.updatePassword('id', 'good', 'New12345'),
    ).resolves.toMatchObject({ token: 'jwt' });
  });
});
