import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser } from './helpers/test-users';

describe('Storefront Catalog API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('should list only Active categories & products, support bestsellers, detail, and check-stock', async () => {
    const { accessToken } = await setupAdminUser(app);

    const motoCat = await createCategoryViaApi(app, accessToken, {
      store: 'dream-moto',
      name: 'Helmets',
      slug: 'helmets',
      status: 'Active',
    });
    const inactiveCat = await createCategoryViaApi(app, accessToken, {
      store: 'dream-moto',
      name: 'Hidden',
      slug: 'hidden',
      status: 'Inactive',
    });
    const decoreCat = await createCategoryViaApi(app, accessToken, {
      store: 'dream-decore',
      name: 'Architectural Lighting',
      slug: 'lighting',
      status: 'Active',
    });

    const activeHelmet = await createProductViaApi(app, accessToken, motoCat.id, {
      store: 'dream-moto',
      name: 'Carbon Helmet',
      slug: 'carbon-helmet',
      sku: 'DM-HLM-001',
      price: 250,
      isBestseller: true,
      status: 'Active',
      variants: [
        { size: 'M', color: 'Matte Black', stock: 5 },
        { size: 'L', color: 'Matte Black', stock: 1 },
      ],
    });

    await createProductViaApi(app, accessToken, motoCat.id, {
      store: 'dream-moto',
      name: 'Draft Helmet',
      slug: 'draft-helmet',
      sku: 'DM-HLM-002',
      status: 'Draft',
    });

    await createProductViaApi(app, accessToken, inactiveCat.id, {
      store: 'dream-moto',
      name: 'Hidden Cat Product',
      slug: 'hidden-cat-product',
      sku: 'DM-HID-001',
      status: 'Active',
    });

    await createProductViaApi(app, accessToken, decoreCat.id, {
      store: 'dream-decore',
      name: 'Brass Floor Lamp',
      slug: 'brass-floor-lamp',
      sku: 'DD-LMP-001',
      price: 420,
      isBestseller: true,
      status: 'Active',
      stock: 4,
    });

    // 1. Public categories (dream-moto)
    const catsRes = await request(app.server)
      .get('/api/categories?store=dream-moto')
      .expect(200);
    expect(catsRes.body.data).toHaveLength(1);
    expect(catsRes.body.data[0].slug).toBe('helmets');
    expect(catsRes.body.data[0].productCount).toBe(1);

    // 2. Public category by slug
    const catDetailRes = await request(app.server)
      .get('/api/categories/helmets?store=dream-moto')
      .expect(200);
    expect(catDetailRes.body.data.name).toBe('Helmets');

    // 3. Public products filter
    const prodListRes = await request(app.server)
      .get('/api/products?store=dream-moto&category=helmets&sort=price_asc')
      .expect(200);
    expect(prodListRes.body.data).toHaveLength(1);
    expect(prodListRes.body.data[0].slug).toBe('carbon-helmet');

    // 4. Cross-store bestsellers
    const bestRes = await request(app.server)
      .get('/api/products/bestsellers')
      .expect(200);
    expect(bestRes.body.data).toHaveLength(2);

    // 5. Product detail by slug
    const detailRes = await request(app.server)
      .get('/api/products/carbon-helmet')
      .expect(200);
    expect(detailRes.body.data.id).toBe(activeHelmet.id);

    // 6. Check stock (one available, one insufficient)
    const stockRes = await request(app.server)
      .post('/api/products/check-stock')
      .send([
        {
          productId: activeHelmet.id,
          size: 'M',
          color: 'Matte Black',
          qty: 3,
        },
        {
          productId: activeHelmet.id,
          size: 'L',
          color: 'Matte Black',
          qty: 2,
        },
      ])
      .expect(200);

    expect(stockRes.body.data.allAvailable).toBe(false);
    expect(stockRes.body.data.items[0].available).toBe(true);
    expect(stockRes.body.data.items[1].available).toBe(false);
    expect(stockRes.body.data.items[1].availableStock).toBe(1);
  });

  it('GET /api/products/:idOrSlug should return 404 for unknown product', async () => {
    await request(app.server).get('/api/products/does-not-exist').expect(404);
  });
});
