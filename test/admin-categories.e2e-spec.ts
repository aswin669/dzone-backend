import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser, setupRegularUserToken } from './helpers/test-users';

describe('Admin Categories API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('GET /api/admin/categories should return 401 without token', async () => {
    const res = await request(app.server)
      .get('/api/admin/categories')
      .expect(401);
    expect(res.body.status).toBe('error');
  });

  it('GET /api/admin/categories should return 403 for non-admin user', async () => {
    await setupAdminUser(app);
    const userToken = await setupRegularUserToken(app);

    const res = await request(app.server)
      .get('/api/admin/categories')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);
    expect(res.body.status).toBe('error');
  });

  it('POST /api/admin/categories should return 400 for invalid payload', async () => {
    const { accessToken } = await setupAdminUser(app);

    const res = await request(app.server)
      .post('/api/admin/categories')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ store: 'invalid-store', name: '' })
      .expect(400);
    expect(res.body.status).toBe('error');
  });

  it('should create, list, update, toggle status, and delete a category', async () => {
    const { accessToken } = await setupAdminUser(app);

    const created = await request(app.server)
      .post('/api/admin/categories')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        store: 'dream-moto',
        name: 'Helmets',
        slug: 'helmets',
        icon: '◒',
        subcategories: ['Full Face', 'Modular'],
      })
      .expect(201);

    expect(created.body.status).toBe('success');
    const categoryId = created.body.data.id as string;

    const listRes = await request(app.server)
      .get('/api/admin/categories?store=dream-moto&search=Helm')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].id).toBe(categoryId);

    const patchRes = await request(app.server)
      .patch(`/api/admin/categories/${categoryId}/status`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ status: 'Inactive' })
      .expect(200);
    expect(patchRes.body.data.status).toBe('Inactive');

    await request(app.server)
      .delete(`/api/admin/categories/${categoryId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    await request(app.server)
      .get(`/api/admin/categories/${categoryId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(404);
  });

  it('DELETE /api/admin/categories/:id should return 409 when products are linked', async () => {
    const { accessToken } = await setupAdminUser(app);
    const category = await createCategoryViaApi(app, accessToken);
    await createProductViaApi(app, accessToken, category.id);

    const res = await request(app.server)
      .delete(`/api/admin/categories/${category.id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(409);
    expect(res.body.status).toBe('error');
  });
});
