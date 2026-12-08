import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app';

export type TestApp = FastifyInstance;

export async function buildTestApp(): Promise<TestApp> {
  const app = await buildApp();
  await app.ready();
  return app;
}

export async function closeTestApp(app: TestApp): Promise<void> {
  if (app) {
    await app.close();
  }
}
