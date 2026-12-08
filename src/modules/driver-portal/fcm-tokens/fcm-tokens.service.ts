import { Injectable, Logger } from '@nestjs/common';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { UsersRepository } from '../../identity/users/repository/users.repository.js';

@Injectable()
export class FcmTokensService {
  private readonly logger = new Logger(FcmTokensService.name);

  constructor(
    private readonly users: UsersRepository,
    private readonly tenant: TenantService,
  ) {}

  /** Registers the caller's device for push; the device leaves any other account it was on. */
  async save(fcmToken: string) {
    const { id: userId } = this.tenant.user();
    const fcmTokens = await this.users.addFcmToken(userId, fcmToken);
    this.logger.log(`FCM token saved for user ${userId}`);
    return { userId, fcmTokens };
  }
}
