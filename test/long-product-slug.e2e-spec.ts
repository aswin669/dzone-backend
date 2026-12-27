import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser } from './helpers/test-users';

describe('Long product slugs (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('opens a product whose slug is over 100 characters', async () => {
    const { accessToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, accessToken, { store: 'd-zone' });
    const slug = 'wall-mount-helmet-holder-'.repeat(6) + 'x';
    await createProductViaApi(app, accessToken, cat.id, { store: 'd-zone', slug });

    const res = await request(app.server).get(`/api/products/${slug}?store=d-zone`).expect(200);
    expect(res.body.data.slug).toBe(slug);
  });
});
