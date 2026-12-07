import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Types } from 'mongoose';

export interface TokenClaims {
  userId: string;
  companyId?: string | null;
  role: string;
  iat: number;
}

/** Issues the API's bearer tokens in the Express app's format (`userId`, `companyId`, `role`), so existing clients keep working. */
@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  issue(user: {
    _id: Types.ObjectId | string;
    companyId?: Types.ObjectId | string | null;
    role: string;
  }): Promise<string> {
    return this.jwt.signAsync({
      userId: String(user._id),
      companyId: user.companyId ? String(user.companyId) : undefined,
      role: user.role,
    });
  }

  verify(token: string): Promise<TokenClaims> {
    return this.jwt.verifyAsync<TokenClaims>(token, { algorithms: ['HS256'] });
  }
}
