import { ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { vi, type Mock } from 'vitest';
import type { AuthUser } from '../../src/common/interfaces/user.interface.js';
import type { CacheService } from '../../src/shared/cache/cache.service.js';
import type { TenantService } from '../../src/shared/tenant/tenant.service.js';

type Fn = (...args: never[]) => unknown;
/** Every method of T as a Vitest mock. */
export type Mocked<T> = { [K in keyof T]: T[K] extends Fn ? Mock<T[K]> : T[K] };

/**
 * A test double for a class: only the methods a test sets exist. The cast is the one place where a partial double
 * stands in for the real type; calling a method the test did not set fails loudly.
 */
export function double<T extends object>(
  methods: Partial<Mocked<T>> = {},
): Mocked<T> & T {
  return new Proxy(methods, {
    get(target, key) {
      if (key in target) return Reflect.get(target, key);
      if (key === 'then') return undefined;
      throw new Error(`Test double: ${String(key)} was not set`);
    },
  }) as Mocked<T> & T;
}

export const oid = () => new Types.ObjectId();
export const hex = () => oid().toHexString();

/** A cache that always loads, so services are tested without Redis. */
export function passThroughCache() {
  return double<CacheService>({
    wrap: vi.fn(
      (
        _ns: string,
        _scope: string,
        _key: string,
        load: () => Promise<unknown>,
      ) => load(),
    ) as Mocked<CacheService>['wrap'],
    invalidate: vi.fn(async () => undefined),
  });
}

/** The caller, as `TenantService` gives it to services; a user without a company is refused like the real one. */
export function tenantOf(user: Partial<AuthUser> & Pick<AuthUser, 'role'>) {
  const full: AuthUser = {
    id: hex(),
    name: 'Tester',
    email: 'tester@unit.test',
    companyId: hex(),
    ...user,
  };
  return double<TenantService>({
    user: vi.fn(() => full),
    companyId: vi.fn(() => {
      if (!full.companyId) throw new ForbiddenException('Company not found');
      return full.companyId;
    }),
    companyObjectId: vi.fn(
      () => new Types.ObjectId(full.companyId ?? undefined),
    ),
  });
}

/** A stored record with only the fields a test needs; the services under test read no others. */
export function record<T>(fields: Partial<T>): T {
  return fields as T;
}
