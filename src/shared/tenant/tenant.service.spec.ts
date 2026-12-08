import { AuthenticationContext } from '@nestjs/authentication';
import { ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { AuthUser } from '../../common/interfaces/user.interface.js';
import { TenantService } from './tenant.service.js';

const user = (over: Partial<AuthUser> = {}): AuthUser => ({
  id: new Types.ObjectId().toHexString(),
  name: 'Tester',
  email: 't@tenant.test',
  role: 'admin',
  companyId: new Types.ObjectId().toHexString(),
  ...over,
});

describe('TenantService', () => {
  const context = new AuthenticationContext<AuthUser>();
  const tenant = new TenantService(context);

  it('gives the company of the signed-in caller', () => {
    const caller = user();
    context.run({ user: caller }, () => {
      expect(tenant.user()).toBe(caller);
      expect(tenant.companyId()).toBe(caller.companyId);
      expect(tenant.companyObjectId().toHexString()).toBe(caller.companyId);
    });
  });

  it('fails closed for a caller without a company', () => {
    context.run(
      { user: user({ role: 'super-admin', companyId: null }) },
      () => {
        expect(() => tenant.companyId()).toThrow(ForbiddenException);
        expect(() => tenant.companyObjectId()).toThrow('Company not found');
      },
    );
  });

  it('refuses to answer outside an authenticated context', () => {
    expect(() => tenant.companyId()).toThrow();
  });

  it('keeps concurrent callers apart', async () => {
    const a = user();
    const b = user();
    const read = (caller: AuthUser, delay: number) =>
      context.run({ user: caller }, async () => {
        await new Promise((resolve) => setTimeout(resolve, delay));
        return tenant.companyId();
      });
    await expect(Promise.all([read(a, 20), read(b, 5)])).resolves.toEqual([
      a.companyId,
      b.companyId,
    ]);
  });
});
