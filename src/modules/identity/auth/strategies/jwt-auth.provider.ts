import { Injectable, type ExecutionContext } from '@nestjs/common';
import {
  AuthenticationError,
  AuthenticationProvider,
  AuthenticationRegistry,
} from '@nestjs/authentication';
import { InjectModel } from '@nestjs/mongoose';
import { TokenExpiredError } from '@nestjs/jwt';
import { isValidObjectId, type Model } from 'mongoose';
import { MESSAGES, type Role } from '../../../../common/constants/index.js';
import type { AuthUser } from '../../../../common/interfaces/user.interface.js';
import { MODEL } from '../../../../shared/database/models.js';
import type { User } from '../../entities/user.schema.js';
import { TokenService, type TokenClaims } from '../token.service.js';

/**
 * Bearer tokens signed with JWT_SECRET (the legacy format). The user is loaded on every request, so a deactivated
 * user, a changed role or a password change takes effect at once. Over Socket.IO the token may also come in
 * `handshake.auth.token`, as the existing clients send it.
 */
@Injectable()
export class JwtAuthProvider extends AuthenticationProvider<AuthUser> {
  constructor(
    private readonly tokens: TokenService,
    @InjectModel(MODEL.User) private readonly users: Model<User>,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  async authenticate(context: ExecutionContext) {
    const token = this.tokenOf(context);
    if (!token)
      throw new AuthenticationError(MESSAGES.notLoggedIn, {
        challenge: 'Bearer',
      });
    return { user: await this.resolve(token) };
  }

  challenge() {
    return 'Bearer';
  }

  /** Verifies a token and returns the current user, or throws `AuthenticationError`. */
  async resolve(token: string): Promise<AuthUser> {
    let claims: TokenClaims;
    try {
      claims = await this.tokens.verify(token);
    } catch (error) {
      throw new AuthenticationError(
        error instanceof TokenExpiredError
          ? MESSAGES.tokenExpired
          : MESSAGES.invalidToken,
      );
    }
    if (!claims.userId || !isValidObjectId(claims.userId))
      throw new AuthenticationError(MESSAGES.invalidToken);
    if (claims.role !== 'super-admin' && !claims.companyId)
      throw new AuthenticationError(MESSAGES.invalidToken);

    const user = await this.users
      .findById(claims.userId)
      .select('name email role companyId active changedPasswordAt jobId')
      .lean();
    if (!user) throw new AuthenticationError(MESSAGES.userNotFound);

    const companyId = user.companyId ? String(user.companyId) : null;
    if (user.role !== 'super-admin' && companyId !== claims.companyId)
      throw new AuthenticationError(MESSAGES.companyMismatch);
    if (
      user.changedPasswordAt &&
      Math.floor(user.changedPasswordAt.getTime() / 1000) > claims.iat
    ) {
      throw new AuthenticationError(MESSAGES.passwordChanged);
    }
    if (user.active === false)
      throw new AuthenticationError(MESSAGES.deactivated);

    return {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role as Role,
      companyId: user.role === 'super-admin' ? null : companyId,
      jobId: user.jobId ?? undefined,
    };
  }

  private tokenOf(context: ExecutionContext): string | undefined {
    const header = this.header(context, 'authorization');
    if (header?.startsWith('Bearer '))
      return header.slice(7).trim() || undefined;
    if (context.getType() === 'ws') {
      const auth = context
        .switchToWs()
        .getClient<{ handshake?: { auth?: { token?: unknown } } }>().handshake
        ?.auth?.token;
      if (typeof auth === 'string')
        return auth.startsWith('Bearer ') ? auth.slice(7) : auth;
    }
    return undefined;
  }
}
