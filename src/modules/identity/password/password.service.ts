import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Env } from '../../../config/env.js';
import { EmailService } from '../../../shared/email/email.service.js';
import { BcryptPasswordHasher } from '../auth/password-hasher.js';
import { TokenService } from '../auth/token.service.js';
import { toUserResponse } from '../users/dto/user-response.dto.js';
import { UsersRepository } from '../users/repository/users.repository.js';

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 2 * 60 * 1000;
const MAX_CODES_PER_HOUR = 5;
const MAX_VERIFY_ATTEMPTS = 5;

@Injectable()
export class PasswordService {
  private readonly logger = new Logger(PasswordService.name);
  private readonly codeKey: string;

  constructor(
    private readonly users: UsersRepository,
    private readonly hasher: BcryptPasswordHasher,
    private readonly tokens: TokenService,
    private readonly email: EmailService,
    config: ConfigService<Env, true>,
  ) {
    this.codeKey = config.get('JWT_SECRET', { infer: true });
  }

  async updatePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    const invalid = new BadRequestException(
      '🛑 Current or new password is invalid. Please check and try again.',
    );
    const current = await this.users.findPasswordHash(userId);
    if (
      !current ||
      !(await this.hasher.verify(currentPassword, current.password))
    )
      throw invalid;

    const user = await this.users.setPassword(userId, newPassword, {
      changedAt: new Date(),
    });
    if (!user) throw invalid;
    this.logger.log(`Password updated for user ${userId}`);
    return { user: toUserResponse(user), token: await this.tokens.issue(user) };
  }

  /**
   * Sends a reset code. The answer is the same whether or not the email is registered and whether or not a limit
   * was hit, so the endpoint can't be used to find accounts.
   */
  async sendResetCode(email: string, resend: boolean): Promise<void> {
    const user = await this.users.findWithResetState(email);
    if (!user || user.active === false) return;

    const now = Date.now();
    if (
      user.lastResetCodeSentAt &&
      now - user.lastResetCodeSentAt.getTime() < RESEND_COOLDOWN_MS
    )
      return;
    const recent = (user.resetCodeRequests ?? []).filter(
      (t) => t.getTime() > now - 60 * 60 * 1000,
    );
    if (recent.length >= MAX_CODES_PER_HOUR) return;

    const code = randomInt(100_000, 1_000_000).toString();
    await this.users.saveResetCode(user._id, {
      passwordResetCode: this.digest(code),
      passwordResetCodeExpiresAt: new Date(now + CODE_TTL_MS),
      lastResetCodeSentAt: new Date(now),
      resetCodeRequests: [...recent, new Date(now)],
    });

    try {
      await this.email.send(
        user.email,
        resend ? 'Reset your password (Resent Code)' : 'Reset your password',
        `Hello ${user.name}, your ${resend ? 'new ' : ''}reset code is ${code}. It expires in 10 minutes.`,
      );
    } catch (error) {
      await this.users.clearResetCode(user._id);
      this.logger.error(
        `Reset email failed for user ${String(user._id)}: ${(error as Error).message}`,
      );
    }
  }

  /** Checks a code for one account; five wrong guesses spend the code. */
  async verifyResetCode(email: string, code: string): Promise<void> {
    const invalid = new UnauthorizedException(
      '🛑 Invalid or expired reset code',
    );
    const user = await this.users.findWithResetState(email);
    if (
      !user?.passwordResetCode ||
      !user.passwordResetCodeExpiresAt ||
      user.passwordResetCodeExpiresAt.getTime() <= Date.now()
    ) {
      throw invalid;
    }

    if (!this.matches(code, user.passwordResetCode)) {
      const attempts = (user.passwordResetAttempts ?? 0) + 1;
      if (attempts >= MAX_VERIFY_ATTEMPTS)
        await this.users.clearResetCode(user._id);
      else await this.users.setResetAttempts(user._id, attempts);
      throw invalid;
    }

    await this.users.markResetVerified(user._id);
  }

  async resetPassword(email: string, newPassword: string): Promise<string> {
    const notVerified = new BadRequestException(
      '🛑 Reset code is not verified',
    );
    const pending = await this.users.findWithResetState(email);
    if (
      !pending?.passwordResetCodeVerified ||
      !pending.passwordResetCodeExpiresAt ||
      pending.passwordResetCodeExpiresAt.getTime() <= Date.now()
    ) {
      throw notVerified;
    }

    const user = await this.users.setPassword(
      String(pending._id),
      newPassword,
      {
        changedAt: new Date(),
        clearReset: true,
      },
    );
    if (!user) throw notVerified;
    this.logger.log(`Password reset for user ${String(user._id)}`);
    return this.tokens.issue(user);
  }

  private digest(code: string): string {
    return createHmac('sha256', this.codeKey).update(code).digest('hex');
  }

  private matches(code: string, stored: string): boolean {
    const expected = Buffer.from(stored, 'hex');
    const actual = Buffer.from(this.digest(code), 'hex');
    return (
      expected.length === actual.length && timingSafeEqual(expected, actual)
    );
  }
}
