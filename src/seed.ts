import { Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { z } from 'zod';
import { validateEnv } from './config/env.js';
import { newPassword } from './modules/identity/auth/dto/password.rules.js';
import { IdentityRepositoriesModule } from './modules/identity/identity-repositories.module.js';
import { UsersRepository } from './modules/identity/users/repository/users.repository.js';
import { DatabaseModule } from './shared/database/database.module.js';

const superAdminSchema = z.object({
  SUPER_ADMIN_NAME: z.string().trim().min(3).max(30).default('Super Admin'),
  SUPER_ADMIN_EMAIL: z
    .email('SUPER_ADMIN_EMAIL must be a valid email')
    .trim()
    .toLowerCase(),
  SUPER_ADMIN_PASSWORD: newPassword(
    'SUPER_ADMIN_PASSWORD is required',
    'SUPER_ADMIN_PASSWORD must be at least 5 characters',
  ),
});

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv,
    }),
    DatabaseModule,
    IdentityRepositoriesModule,
  ],
})
class SeedModule {}

/** Creates the platform super-admin from SUPER_ADMIN_* when none exists. Run with `npm run seed`. */
async function seed() {
  const logger = new Logger('Seed');
  const parsed = superAdminSchema.safeParse(process.env);
  if (!parsed.success) {
    logger.error(parsed.error.issues.map((issue) => issue.message).join('; '));
    process.exitCode = 1;
    return;
  }

  const app = await NestFactory.createApplicationContext(SeedModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const users = app.get(UsersRepository);
    if (await users.superAdminExists()) {
      logger.log('A super-admin already exists; nothing to do');
      return;
    }
    const { SUPER_ADMIN_NAME, SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD } =
      parsed.data;
    if (await users.emailTaken(SUPER_ADMIN_EMAIL)) {
      logger.error('SUPER_ADMIN_EMAIL already belongs to another account');
      process.exitCode = 1;
      return;
    }
    const admin = await users.create({
      name: SUPER_ADMIN_NAME,
      email: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
      role: 'super-admin',
    });
    logger.log(`Super-admin ${String(admin._id)} created`);
  } finally {
    await app.close();
  }
}

await seed();
