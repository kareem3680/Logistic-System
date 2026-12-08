import { Module } from '@nestjs/common';
import { DriverLoadsModule } from './driver-loads/driver-loads.module.js';
import { FcmTokensModule } from './fcm-tokens/fcm-tokens.module.js';
import { PayCheckModule } from './pay-check/pay-check.module.js';
import { TimeOffModule } from './time-off/time-off.module.js';

@Module({
  imports: [DriverLoadsModule, PayCheckModule, FcmTokensModule, TimeOffModule],
})
export class DriverPortalModule {}
