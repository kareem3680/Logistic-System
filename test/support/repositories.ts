import { type Provider, type Type } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { Types, type Connection } from 'mongoose';
import { DatabaseModule } from '../../src/shared/database/database.module.js';

export interface RepositoryHarness {
  get<T>(type: Type<T>): T;
  connection: Connection;
  close: () => Promise<void>;
}

/**
 * The real models on the disposable MongoDB that `e2e-env.ts` points at (a fresh database per file, dropped at the
 * end), with only the repositories under test: no HTTP, no cache, no other module.
 */
export async function repositoryHarness(
  repositories: Provider[],
): Promise<RepositoryHarness> {
  const moduleRef: TestingModule = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      DatabaseModule,
    ],
    providers: repositories,
  }).compile();
  await moduleRef.init();
  const connection = moduleRef.get<Connection>(getConnectionToken());
  await Promise.all(Object.values(connection.models).map((m) => m.init()));
  return {
    get: (type) => moduleRef.get(type),
    connection,
    close: async () => {
      await connection.dropDatabase();
      await moduleRef.close();
    },
  };
}

export const newId = () => new Types.ObjectId().toHexString();
