import { JwtService } from '@nestjs/jwt';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { TokenService } from './token.service.js';

const secret = 'unit-test-secret-that-is-at-least-32-bytes';
const tokens = new TokenService(new JwtService({ secret }));

describe('TokenService', () => {
  it('issues tokens with the legacy claims and reads them back', async () => {
    const user = {
      _id: new Types.ObjectId(),
      companyId: new Types.ObjectId(),
      role: 'admin',
    };
    const claims = await tokens.verify(await tokens.issue(user));
    expect(claims).toMatchObject({
      userId: String(user._id),
      companyId: String(user.companyId),
      role: 'admin',
    });
  });

  it('leaves companyId out for a user without a company', async () => {
    const claims = await tokens.verify(
      await tokens.issue({
        _id: new Types.ObjectId(),
        companyId: null,
        role: 'super-admin',
      }),
    );
    expect(claims.companyId).toBeUndefined();
  });

  it('rejects a token signed with another key', async () => {
    const forged = await new JwtService({
      secret: 'another-secret-of-at-least-32-bytes!!',
    }).signAsync({
      userId: 'x',
      role: 'super-admin',
    });
    await expect(tokens.verify(forged)).rejects.toThrow();
  });

  it('rejects an unsigned token', async () => {
    const b64 = (v: object) =>
      Buffer.from(JSON.stringify(v)).toString('base64url');
    const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ userId: 'x', role: 'super-admin' })}.`;
    await expect(tokens.verify(unsigned)).rejects.toThrow();
  });
});
