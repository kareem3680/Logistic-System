import { Injectable, type OnModuleInit } from '@nestjs/common';
import { compare, getRounds, hash } from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { PASSWORD_COST } from '../entities/user.schema.js';

/**
 * bcrypt, as the Express app stored passwords. `verify` compares against a dummy hash when there is no user, so an
 * unknown email takes as long as a wrong password.
 */
@Injectable()
export class BcryptPasswordHasher implements OnModuleInit {
  private dummyHash = '';

  async onModuleInit() {
    this.dummyHash = await hash(randomBytes(16).toString('hex'), PASSWORD_COST);
  }

  async verify(
    password: string,
    storedHash: string | null | undefined,
  ): Promise<boolean> {
    const matches = await compare(password, storedHash || this.dummyHash);
    return matches && !!storedHash;
  }

  needsRehash(storedHash: string): boolean {
    try {
      return getRounds(storedHash) < PASSWORD_COST;
    } catch {
      return false;
    }
  }
}
