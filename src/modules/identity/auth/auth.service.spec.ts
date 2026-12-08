import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { double, oid, record } from '../../../../test/support/unit.js';
import type { User } from '../entities/user.schema.js';
import { UsersRepository } from '../users/repository/users.repository.js';
import { AuthService } from './auth.service.js';
import { BcryptPasswordHasher } from './password-hasher.js';
import { TokenService } from './token.service.js';

describe('AuthService.logIn', () => {
  const user = record<User>({
    _id: oid(),
    email: 'u@x.test',
    password: 'stored-hash',
    active: true,
    role: 'admin',
  });
  let users: ReturnType<typeof double<UsersRepository>>;
  let hasher: ReturnType<typeof double<BcryptPasswordHasher>>;
  let tokens: ReturnType<typeof double<TokenService>>;
  let service: AuthService;

  beforeEach(() => {
    users = double<UsersRepository>({
      findWithPassword: vi.fn(async () => user),
      setPassword: vi.fn(async () => null),
    });
    hasher = double<BcryptPasswordHasher>({
      verify: vi.fn(async () => true),
      needsRehash: vi.fn(() => false),
    });
    tokens = double<TokenService>({ issue: vi.fn(async () => 'jwt') });
    service = new AuthService(users, hasher, tokens);
  });

  it('answers the user without the password, and a token', async () => {
    const result = await service.logIn('u@x.test', 'pw');
    expect(result.token).toBe('jwt');
    expect(result.user).not.toHaveProperty('password');
  });

  it('checks a password even for an unknown email, and answers the same error', async () => {
    users.findWithPassword = vi.fn(async () => null);
    hasher.verify = vi.fn(async () => false);
    await expect(service.logIn('nobody@x.test', 'pw')).rejects.toThrow(
      'Invalid email or password',
    );
    expect(hasher.verify).toHaveBeenCalledWith('pw', undefined);
  });

  it('a wrong password is a 401, and reveals nothing about deactivation', async () => {
    users.findWithPassword = vi.fn(async () =>
      record<User>({ ...user, active: false }),
    );
    hasher.verify = vi.fn(async () => false);
    await expect(service.logIn('u@x.test', 'bad')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('a deactivated account is told so only after a correct password', async () => {
    users.findWithPassword = vi.fn(async () =>
      record<User>({ ...user, active: false }),
    );
    await expect(service.logIn('u@x.test', 'pw')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(tokens.issue).not.toHaveBeenCalled();
  });

  it('rehashes a legacy hash at sign-in', async () => {
    hasher.needsRehash = vi.fn(() => true);
    await service.logIn('u@x.test', 'pw');
    expect(users.setPassword).toHaveBeenCalledWith(String(user._id), 'pw');
  });

  it('sign-up is closed', () => {
    expect(() => service.signUp()).toThrow(ForbiddenException);
  });
});
