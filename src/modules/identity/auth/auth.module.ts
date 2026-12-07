import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import type { StringValue } from 'ms';
import { accessTokenTtl, type Env } from '../../../config/env.js';
import { IdentityRepositoriesModule } from '../identity-repositories.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { BcryptPasswordHasher } from './password-hasher.js';
import { RolesPolicy } from './policies/roles.policy.js';
import { JwtAuthProvider } from './strategies/jwt-auth.provider.js';
import { TokenService } from './token.service.js';

@Module({
  imports: [
    IdentityRepositoriesModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        // The secret as configured: tokens already issued by the Express app keep verifying.
        secret: config.get('JWT_SECRET', { infer: true }),
        signOptions: {
          algorithm: 'HS256',
          expiresIn: accessTokenTtl({
            JWT_ACCESS_EXPIRE: config.get('JWT_ACCESS_EXPIRE', { infer: true }),
            JWT_EXPIRE_IN: config.get('JWT_EXPIRE_IN', { infer: true }),
          }) as StringValue,
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    TokenService,
    JwtAuthProvider,
    RolesPolicy,
    BcryptPasswordHasher,
    AuthService,
  ],
  exports: [TokenService, JwtAuthProvider, BcryptPasswordHasher],
})
export class AuthModule {}
