import { describe, expect, it, vi } from 'vitest';
import { double, tenantOf } from '../../../../test/support/unit.js';
import { UsersRepository } from '../../identity/users/repository/users.repository.js';
import { FcmTokensService } from './fcm-tokens.service.js';

describe('FcmTokensService', () => {
  it('saves the token for the caller, not for a user named in the request', async () => {
    const users = double<UsersRepository>({
      addFcmToken: vi.fn(async () => ['t1', 't2']),
    });
    const tenant = tenantOf({ role: 'driver' });
    const service = new FcmTokensService(users, tenant);
    await expect(service.save('t2')).resolves.toEqual({
      userId: tenant.user().id,
      fcmTokens: ['t1', 't2'],
    });
    expect(users.addFcmToken).toHaveBeenCalledWith(tenant.user().id, 't2');
  });
});
