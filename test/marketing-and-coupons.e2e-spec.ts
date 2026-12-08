import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser } from './helpers/test-users';

describe('Marketing (Banners, Flash Sales, Deals) & Coupons API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('Admin marketing/coupon endpoints should return 401 without token', async () => {
    await request(app.server).get('/api/admin/banners').expect(401);
    await request(app.server).get('/api/admin/flash-sales').expect(401);
    await request(app.server).get('/api/admin/deals').expect(401);
    await request(app.server).get('/api/admin/coupons').expect(401);
  });

  it('should manage banners, flash sales, and limited deals and serve active ones publicly', async () => {
    const { accessToken } = await setupAdminUser(app);
    const category = await createCategoryViaApi(app, accessToken, {
      store: 'dream-moto',
    });
    const product = await createProductViaApi(app, accessToken, category.id, {
      store: 'dream-moto',
      price: 1500,
      status: 'Active',
    });

    const now = Date.now();
    const past = new Date(now - 60 * 60 * 1000).toISOString();
    const future = new Date(now + 24 * 60 * 60 * 1000).toISOString();

    // 1. Banner CRUD + public fetch
    const bannerRes = await request(app.server)
      .post('/api/admin/banners')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        store: 'dream-moto',
        title: 'Monsoon Gear Sale',
        desktopImage: 'https://cdn.example.com/banner.jpg',
        sortOrder: 1,
        startsAt: past,
        endsAt: future,
      })
      .expect(201);
    const bannerId = bannerRes.body.data.id as string;

    const pubBanners = await request(app.server)
      .get('/api/marketing/banners?store=DREAM_MOTO')
      .expect(200);
    expect(pubBanners.body.data).toHaveLength(1);
    expect(pubBanners.body.data[0].title).toBe('Monsoon Gear Sale');

    // 2. Flash Sale CRUD + public fetch with populated products
    const saleRes = await request(app.server)
      .post('/api/admin/flash-sales')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        store: 'dream-moto',
        name: 'Weekend Lightning Sale',
        discountPercent: 25,
        productIds: [product.id],
        startTime: past,
        endTime: future,
      })
      .expect(201);
    const saleId = saleRes.body.data.id as string;

    const pubSales = await request(app.server)
      .get('/api/marketing/flash-sales?store=dream-moto')
      .expect(200);
    expect(pubSales.body.data).toHaveLength(1);
    expect(pubSales.body.data[0].products).toHaveLength(1);
    expect(pubSales.body.data[0].products[0].id).toBe(product.id);

    // 3. Limited Deal CRUD + public fetch
    const dealRes = await request(app.server)
      .post('/api/admin/deals')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        store: 'dream-moto',
        productId: product.id,
        dealPrice: 1199,
        originalPrice: 1500,
        endTime: future,
      })
      .expect(201);
    const dealId = dealRes.body.data.id as string;

    const pubDeals = await request(app.server)
      .get('/api/marketing/deals?store=dream-moto')
      .expect(200);
    expect(pubDeals.body.data).toHaveLength(1);
    expect(pubDeals.body.data[0].product.id).toBe(product.id);

    // Cleanup via DELETE
    await request(app.server)
      .delete(`/api/admin/banners/${bannerId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    await request(app.server)
      .delete(`/api/admin/flash-sales/${saleId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    await request(app.server)
      .delete(`/api/admin/deals/${dealId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
  });

  it('should create coupons and validate discount, minOrder, store, and expiry', async () => {
    const { accessToken } = await setupAdminUser(app);
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    await request(app.server)
      .post('/api/admin/coupons')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        code: 'moto20',
        store: 'dream-moto',
        type: 'PERCENTAGE',
        value: 20,
        minOrder: 1000,
        maxDiscount: 300,
        expiryDate: future,
      })
      .expect(201);

    await request(app.server)
      .post('/api/admin/coupons')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        code: 'EXPIRED10',
        type: 'FIXED',
        value: 100,
        expiryDate: past,
      })
      .expect(201);

    // Valid percentage coupon capped by maxDiscount (20% of 2000 = 400 -> capped at 300)
    const validRes = await request(app.server)
      .post('/api/coupons/validate')
      .send({ code: 'MOTO20', store: 'dream-moto', subtotal: 2000 })
      .expect(200);
    expect(validRes.body.data.valid).toBe(true);
    expect(validRes.body.data.discount).toBe(300);

    // Below minOrder -> 400
    await request(app.server)
      .post('/api/coupons/validate')
      .send({ code: 'MOTO20', store: 'dream-moto', subtotal: 500 })
      .expect(400);

    // Wrong store -> 400
    await request(app.server)
      .post('/api/coupons/validate')
      .send({ code: 'MOTO20', store: 'dream-decore', subtotal: 2000 })
      .expect(400);

    // Expired coupon -> 400
    await request(app.server)
      .post('/api/coupons/validate')
      .send({ code: 'EXPIRED10', subtotal: 2000 })
      .expect(400);

    // Unknown coupon -> 404
    await request(app.server)
      .post('/api/coupons/validate')
      .send({ code: 'NOPE', subtotal: 2000 })
      .expect(404);
  });
});
