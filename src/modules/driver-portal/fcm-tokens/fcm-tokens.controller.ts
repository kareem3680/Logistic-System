import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import {
  saveFcmTokenSchema,
  type SaveFcmTokenDto,
} from './dto/fcm-token.dto.js';
import { FcmTokensService } from './fcm-tokens.service.js';

@Controller('driver-dashboard/save-fcm-token')
export class FcmTokensController {
  constructor(private readonly fcmTokens: FcmTokensService) {}

  @Post()
  @HttpCode(200)
  @Can(RolesPolicy, 'signedIn')
  async save(@Body({ schema: saveFcmTokenSchema }) body: SaveFcmTokenDto) {
    return {
      status: 'success',
      message: 'FCM token saved successfully',
      data: await this.fcmTokens.save(body.fcmToken),
    };
  }
}
