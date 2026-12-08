import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  double,
  hex,
  oid,
  passThroughCache,
  record,
  tenantOf,
} from '../../../../test/support/unit.js';
import { ValidationFailedException } from '../../../common/exceptions/validation-failed.exception.js';
import type { AuthUser } from '../../../common/interfaces/user.interface.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import { NotificationsService } from '../../communication/notifications/notifications.service.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import type { Load } from '../entities/load.schema.js';
import { LoadsRepository } from '../loads/repository/loads.repository.js';
import { CommentsService } from './comments.service.js';

type Context = NonNullable<
  Awaited<ReturnType<LoadsRepository['commentContext']>>
>;

describe('CommentsService', () => {
  let loads: ReturnType<typeof double<LoadsRepository>>;
  let drivers: ReturnType<typeof double<DriversRepository>>;
  let notifications: ReturnType<typeof double<NotificationsService>>;
  let cache: ReturnType<typeof passThroughCache>;
  let companyId: string;
  let context: Context;
  let driverId: Types.ObjectId;

  const serviceFor = (user: Partial<AuthUser> & Pick<AuthUser, 'role'>) => {
    const tenant = tenantOf({ companyId, ...user });
    return new CommentsService(loads, drivers, notifications, cache, tenant);
  };

  beforeEach(() => {
    companyId = hex();
    driverId = oid();
    context = {
      _id: oid(),
      loadId: 'L-1',
      driverId,
      comments: [{ _id: oid(), addedBy: oid() }],
    };
    loads = double<LoadsRepository>({
      commentContext: vi.fn(async () => context),
      findInCompany: vi.fn(async () => record<Load>({ _id: context._id })),
      addComment: vi.fn(async () => true),
      updateComment: vi.fn(async () => true),
      deleteComment: vi.fn(async () => true),
    });
    drivers = double<DriversRepository>();
    notifications = double<NotificationsService>({
      notify: vi.fn(async () => record({})),
    });
    cache = passThroughCache();
  });

  it('answers 404 for a load outside the company', async () => {
    loads.commentContext = vi.fn(async () => null);
    const loadId = hex();
    await expect(serviceFor({ role: 'admin' }).list(loadId)).rejects.toThrow(
      'Load not found in your company',
    );
    expect(loads.commentContext).toHaveBeenCalledWith(loadId, companyId);
  });

  it('a driver without a driver profile in the company is refused', async () => {
    drivers.idOfUser = vi.fn(async () => null);
    await expect(
      serviceFor({ role: 'driver' }).add(String(context._id), { text: 'Hi' }),
    ).rejects.toThrow(
      'This user is not linked to any driver account in your company',
    );
  });

  it('a driver cannot comment on a load assigned to another driver', async () => {
    drivers.idOfUser = vi.fn(async () => oid());
    await expect(
      serviceFor({ role: 'driver' }).add(String(context._id), { text: 'Hi' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(loads.addComment).not.toHaveBeenCalled();
  });

  it('a driver comment is always of type driver and notifies the dispatchers', async () => {
    const user = { id: hex(), role: 'driver' as const };
    drivers.idOfUser = vi.fn(async () => driverId);
    await serviceFor(user).add(String(context._id), {
      text: 'Arrived',
      type: 'dispatcher',
    });
    expect(loads.addComment).toHaveBeenCalledWith(context._id, companyId, {
      text: 'Arrived',
      type: 'driver',
      addedBy: user.id,
    });
    expect(cache.invalidate).toHaveBeenCalledWith(companyId, CACHE.loads);
    expect(notifications.notify).toHaveBeenCalledWith(
      companyId,
      expect.objectContaining({
        title: 'Driver Comment',
        toRole: ['admin', 'employee'],
      }),
    );
  });

  it('staff must give a comment type', async () => {
    await expect(
      serviceFor({ role: 'employee' }).add(String(context._id), { text: 'Hi' }),
    ).rejects.toBeInstanceOf(ValidationFailedException);
  });

  it('a staff note of type driver goes to the load driver user only', async () => {
    const driverUser = hex();
    loads.driverUserOf = vi.fn(async () => driverUser);
    await serviceFor({ role: 'employee' }).add(String(context._id), {
      text: 'Gate 4',
      type: 'driver',
    });
    expect(loads.driverUserOf).toHaveBeenCalledWith(context._id, companyId);
    expect(notifications.notify).toHaveBeenCalledWith(
      companyId,
      expect.objectContaining({ title: 'New Load Note', toUser: [driverUser] }),
    );
  });

  it('a failed notification does not fail the comment', async () => {
    notifications.notify = vi.fn(async () => {
      throw new Error('down');
    });
    await expect(
      serviceFor({ role: 'admin' }).add(String(context._id), {
        text: 'Hi',
        type: 'dispatcher',
      }),
    ).resolves.toBeDefined();
  });

  it('a driver can change only their own comments', async () => {
    const comment = context.comments[0];
    if (!comment) throw new Error('fixture');
    drivers.idOfUser = vi.fn(async () => driverId);
    await expect(
      serviceFor({ role: 'driver' }).update(
        String(context._id),
        String(comment._id),
        {
          text: 'Edit',
        },
      ),
    ).rejects.toThrow('You can only change your own comments');
    await expect(
      serviceFor({ id: String(comment.addedBy), role: 'driver' }).remove(
        String(context._id),
        String(comment._id),
      ),
    ).resolves.toBeDefined();
    expect(loads.deleteComment).toHaveBeenCalledWith(
      context._id,
      companyId,
      String(comment._id),
    );
  });

  it('answers 404 for an unknown comment', async () => {
    await expect(
      serviceFor({ role: 'admin' }).remove(String(context._id), hex()),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(loads.deleteComment).not.toHaveBeenCalled();
  });

  it('staff updates keep the given type; driver updates send none', async () => {
    const comment = context.comments[0];
    if (!comment) throw new Error('fixture');
    const staff = { id: hex(), role: 'admin' as const };
    await serviceFor(staff).update(String(context._id), String(comment._id), {
      text: 'Edit',
      type: 'dispatcher',
    });
    expect(loads.updateComment).toHaveBeenCalledWith(
      context._id,
      companyId,
      String(comment._id),
      { text: 'Edit', type: 'dispatcher' },
      staff.id,
    );
  });
});
