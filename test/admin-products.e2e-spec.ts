import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser } from './helpers/test-users';

describe('Admin Products & Inventory API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('GET /api/admin/products should return 401 without token', async () => {
    const res = await request(app.server).get('/api/admin/products').expect(401);
    expect(res.body.status).toBe('error');
  });

  it('should create product with variants, update variant stock, and list low stock', async () => {
    const { accessToken } = await setupAdminUser(app);
    const category = await createCategoryViaApi(app, accessToken, {
      store: 'dream-moto',
      slug: 'helmets',
      name: 'Helmets',
    });

    const product = await createProductViaApi(app, accessToken, category.id, {
      store: 'dream-moto',
      variants: [
        { size: 'M', color: 'Matte Black', sku: 'DM-HLM-M-BLK', stock: 12 },
        { size: 'L', color: 'Matte Black', sku: 'DM-HLM-L-BLK', stock: 3 },
      ],
    });

    expect(product.stock).toBe(15);
    expect(product.variants).toHaveLength(2);

    const lowVariant = product.variants.find((v) => v.size === 'L')!;
    const stockUpdateRes = await request(app.server)
      .patch(`/api/admin/products/${product.id}/stock`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ variantId: lowVariant.id, stock: 2 })
      .expect(200);

    expect(stockUpdateRes.body.data.stock).toBe(14);

    const lowStockRes = await request(app.server)
      .get('/api/admin/inventory/low-stock?limit=5&store=dream-moto')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(lowStockRes.body.status).toBe('success');
    expect(lowStockRes.body.data.length).toBeGreaterThanOrEqual(1);
    expect(lowStockRes.body.data[0].variantId).toBe(lowVariant.id);
    expect(lowStockRes.body.data[0].stock).toBe(2);
  });

  it('should update product status/featured and delete product', async () => {
    const { accessToken } = await setupAdminUser(app);
    const category = await createCategoryViaApi(app, accessToken);
    const product = await createProductViaApi(app, accessToken, category.id);

    const statusRes = await request(app.server)
      .patch(`/api/admin/products/${product.id}/status`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ status: 'Draft', isFeatured: false })
      .expect(200);

    expect(statusRes.body.data.status).toBe('Draft');
    expect(statusRes.body.data.isFeatured).toBe(false);

    await request(app.server)
      .delete(`/api/admin/products/${product.id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    await request(app.server)
      .get(`/api/admin/products/${product.id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(404);
  });
});
