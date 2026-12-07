import { Body, Controller, HttpCode, Patch, Post, Put } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '../../../common/interfaces/user.interface.js';
import { RolesPolicy } from '../auth/policies/roles.policy.js';
import {
  resetPasswordSchema,
  sendResetCodeSchema,
  updatePasswordSchema,
  verifyResetCodeSchema,
  type ResetPasswordDto,
  type SendResetCodeDto,
  type UpdatePasswordDto,
  type VerifyResetCodeDto,
} from './dto/password.dto.js';
import { PasswordService } from './password.service.js';

@Controller('updatePassword')
export class UpdatePasswordController {
  constructor(private readonly passwords: PasswordService) {}

  @Patch()
  @Can(RolesPolicy, 'signedIn')
  async update(
    @CurrentUser() user: AuthUser,
    @Body({ schema: updatePasswordSchema }) body: UpdatePasswordDto,
  ) {
    const result = await this.passwords.updatePassword(
      user.id,
      body.currentPassword,
      body.newPassword,
    );
    return {
      status: 'success',
      message: 'Password updated successfully',
      data: result.user,
      token: result.token,
    };
  }
}

@Public()
@Throttle({ default: { limit: 5, ttl: 60_000 } })
@Controller('forgetPassword')
export class ForgetPasswordController {
  constructor(private readonly passwords: PasswordService) {}

  @Post('sendResetCode')
  @HttpCode(200)
  async send(@Body({ schema: sendResetCodeSchema }) body: SendResetCodeDto) {
    await this.passwords.sendResetCode(body.email, false);
    return { message: 'Reset code sent to your email' };
  }

  @Post('resendResetCode')
  @HttpCode(200)
  async resend(@Body({ schema: sendResetCodeSchema }) body: SendResetCodeDto) {
    await this.passwords.sendResetCode(body.email, true);
    return { message: 'Reset code resent successfully' };
  }

  @Post('verifyResetCode')
  @HttpCode(200)
  async verify(
    @Body({ schema: verifyResetCodeSchema }) body: VerifyResetCodeDto,
  ) {
    await this.passwords.verifyResetCode(body.email, body.resetCode);
    return { message: 'Reset code verified successfully' };
  }

  @Put('resetPassword')
  async reset(@Body({ schema: resetPasswordSchema }) body: ResetPasswordDto) {
    const token = await this.passwords.resetPassword(
      body.email,
      body.newPassword,
    );
    return { message: 'Password has been reset successfully', token };
  }
}
