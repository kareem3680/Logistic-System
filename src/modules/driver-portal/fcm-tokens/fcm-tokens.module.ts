import { Module } from '@nestjs/common';
import { IdentityRepositoriesModule } from '../../identity/identity-repositories.module.js';
import { FcmTokensController } from './fcm-tokens.controller.js';
import { FcmTokensService } from './fcm-tokens.service.js';

@Module({
  imports: [IdentityRepositoriesModule],
  controllers: [FcmTokensController],
  providers: [FcmTokensService],
})
export class FcmTokensModule {}
