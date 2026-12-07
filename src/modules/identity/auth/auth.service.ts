import {
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { toUserResponse } from '../users/dto/user-response.dto.js';
import { UsersRepository } from '../users/repository/users.repository.js';
import { BcryptPasswordHasher } from './password-hasher.js';
import { TokenService } from './token.service.js';

const INVALID_CREDENTIALS = '🛑 Invalid email or password';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly users: UsersRepository,
    private readonly hasher: BcryptPasswordHasher,
    private readonly tokens: TokenService,
  ) {}

  async logIn(email: string, password: string) {
    const user = await this.users.findWithPassword(email);
    const valid = await this.hasher.verify(password, user?.password);
    if (!user || !valid) {
      this.logger.warn('Login failed');
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    // Checked after the password, so the answer doesn't reveal which accounts exist or are deactivated.
    if (user.active === false)
      throw new ForbiddenException(
        '🛑 Your account has been deactivated. Please contact support.',
      );

    if (user.password && this.hasher.needsRehash(user.password)) {
      await this.users.setPassword(String(user._id), password);
    }
    this.logger.log(`User ${String(user._id)} logged in`);
    return {
      user: toUserResponse(user),
      token: await this.tokens.issue(user),
    };
  }

  /**
   * Self sign-up created users from the raw request body, so anyone could register as `super-admin` or join any
   * company as an admin. Accounts are created by company admins (`POST /adminDashboard`) and the first super-admin
   * by `npm run seed`.
   */
  signUp(): never {
    throw new ForbiddenException(
      '🛑 Self sign-up is disabled. Accounts are created by your company administrator.',
    );
  }
}
