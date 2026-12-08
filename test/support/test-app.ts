import type { Type } from '@nestjs/common';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import { getConnectionToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getOptionsToken } from '@nestjs/throttler';
import type { Connection } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { UsersRepository } from '../../src/modules/identity/users/repository/users.repository.js';
import {
  GoogleDriveService,
  type StoredDocument,
  type UploadedFile,
} from '../../src/shared/storage/google-drive.service.js';

export interface TestApp {
  app: NestExpressApplication;
  http: () => request.Agent;
  mail: InMemoryMailTransport;
  connection: Connection;
  close: () => Promise<void>;
}

/**
 * The whole application, as `main.ts` builds it, with mail kept in memory. `storage` replaces Google Drive for tests
 * of the paths after an upload; without it, Drive is unconfigured and uploads answer 503. `controllers` adds test-only
 * routes beside the application's.
 */
export async function createTestApp(
  options: {
    throttle?: boolean;
    storage?: FakeStorage;
    controllers?: Type[];
  } = {},
): Promise<TestApp> {
  const mail = new InMemoryMailTransport();
  let builder = Test.createTestingModule({
    imports: [AppModule],
    controllers: options.controllers ?? [],
  })
    .overrideProvider(MailTransport)
    .useValue(mail);
  if (options.storage)
    builder = builder
      .overrideProvider(GoogleDriveService)
      .useValue(options.storage);
  if (!options.throttle) {
    // The throttler's guard is registered with APP_GUARD, so it is switched off through its options.
    builder = builder.overrideProvider(getOptionsToken()).useValue({
      throttlers: [{ ttl: 60_000, limit: 100 }],
      skipIf: () => true,
    });
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: ['error'],
  });
  configureApp(app);
  await app.init();

  const connection = app.get<Connection>(getConnectionToken());
  return {
    app,
    http: () => request(app.getHttpServer() as App),
    mail,
    connection,
    close: async () => {
      // Index builds run in the background from startup; a build finishing after the drop recreates the database.
      await Promise.all(
        Object.values(connection.models).map((model) => model.init()),
      );
      await connection.dropDatabase();
      await app.close();
    },
  };
}

/** Google Drive stand-in: every upload is "stored" with predictable links, and removals are recorded. */
export class FakeStorage {
  readonly removed: string[] = [];
  private next = 0;

  upload(files: readonly UploadedFile[]): Promise<StoredDocument[]> {
    return Promise.resolve(
      files.map(() => {
        const fileId = `fake-${++this.next}`;
        return {
          fileId,
          viewLink: `https://files.test/${fileId}/view`,
          downloadLink: `https://files.test/${fileId}/download`,
        };
      }),
    );
  }

  removeQuietly(fileIds: readonly string[]): Promise<void> {
    this.removed.push(...fileIds);
    return Promise.resolve();
  }
}

export const SUPER_ADMIN = { email: 'root@e2e.test', password: 'Root12345' };

export async function seedSuperAdmin(t: TestApp): Promise<void> {
  const users = t.app.get(UsersRepository);
  if (!(await users.superAdminExists())) {
    await users.create({
      name: 'Super Admin',
      role: 'super-admin',
      ...SUPER_ADMIN,
    });
  }
}

export async function logIn(
  t: TestApp,
  email: string,
  password: string,
): Promise<string> {
  const res = await t
    .http()
    .post('/api/v1/auth/logIn')
    .send({ email, password })
    .expect(200);
  return (res.body as { token: string }).token;
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export interface Tenant {
  companyId: string;
  adminToken: string;
  adminId: string;
}

/** A company with one admin, created the way the API does it. */
export async function createTenant(
  t: TestApp,
  superToken: string,
  name: string,
): Promise<Tenant> {
  const slug = name.toLowerCase().replace(/\W+/g, '');
  const company = await t
    .http()
    .post('/api/v1/companies')
    .set(bearer(superToken))
    .send({ name, email: `contact@${slug}.test` })
    .expect(201);
  const companyId = (company.body as { data: { id: string } }).data.id;
  const admin = await t
    .http()
    .post('/api/v1/adminDashboard')
    .set(bearer(superToken))
    .send({
      name: `Admin ${name}`,
      email: `admin@${slug}.test`,
      phone: '1000',
      password: 'Admin123',
      passwordConfirmation: 'Admin123',
      role: 'admin',
      companyId,
    })
    .expect(201);
  return {
    companyId,
    adminId: (admin.body as { data: { id: string } }).data.id,
    adminToken: await logIn(t, `admin@${slug}.test`, 'Admin123'),
  };
}
