import { Controller, Get } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import { PayCheckService } from './pay-check.service.js';

@Can(RolesPolicy, 'driver')
@Controller('driver-dashboard/pay-check')
export class PayCheckController {
  constructor(private readonly payCheck: PayCheckService) {}

  @Get()
  async current() {
    return {
      message: 'Driver paycheck retrieved successfully',
      data: await this.payCheck.current(),
    };
  }
}
