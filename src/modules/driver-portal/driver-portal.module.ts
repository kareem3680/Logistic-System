import { Module } from '@nestjs/common';
import { DriverLoadsModule } from './driver-loads/driver-loads.module.js';
import { FcmTokensModule } from './fcm-tokens/fcm-tokens.module.js';
import { PayCheckModule } from './pay-check/pay-check.module.js';

@Module({
  imports: [DriverLoadsModule, PayCheckModule, FcmTokensModule],
})
export class DriverPortalModule {}
