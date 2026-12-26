import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser } from './helpers/test-users';

describe('Public response cache (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    process.env.PUBLIC_CACHE_SECONDS = '60';
    app = await buildTestApp();
  });

  afterAll(async () => {
    delete process.env.PUBLIC_CACHE_SECONDS;
    await closeTestApp(app);
  });

  it('serves repeat reads from memory and drops them on writes, never caching private data', async () => {
    const { accessToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, accessToken, { store: 'dream-moto' });
    const product = await createProductViaApi(app, accessToken, cat.id, {
      store: 'dream-moto',
      price: 100,
      stock: 5,
    });
    const url = '/api/products?store=dream-moto';
    const read = () => request(app.server).get(url).set('Origin', 'http://shop.test').expect(200);

    const first = await read();
    expect(first.headers['x-cache']).toBeUndefined();
    const second = await read();
    expect(second.headers['x-cache']).toBe('HIT');
    expect(second.headers['access-control-allow-origin']).toBeDefined();
    expect(second.headers['content-type']).toBe(first.headers['content-type']);
    expect(second.body).toEqual(first.body);

    // Another storefront is a separate entry; errors are not kept.
    const other = await request(app.server).get('/api/products?store=dream-decore').expect(200);
    expect(other.body.data).toHaveLength(0);
    await request(app.server).get('/api/products/nope').expect(404);
    expect((await request(app.server).get('/api/products/nope').expect(404)).headers['x-cache']).toBeUndefined();

    // Adding to a cart leaves it alone, and carts themselves are never cached.
    const guest = { 'x-cart-id': 'guest-cache' };
    await request(app.server)
      .post('/api/cart/items')
      .set(guest)
      .send({ productId: product.id, qty: 1, store: 'dream-moto' })
      .expect(201);
    expect((await read()).headers['x-cache']).toBe('HIT');
    for (let i = 0; i < 2; i += 1) {
      const cart = await request(app.server).get('/api/cart').set(guest).expect(200);
      expect(cart.headers['x-cache']).toBeUndefined();
    }

    // An admin write shows immediately.
    await prisma.product.update({ where: { id: product.id }, data: { price: 250 } });
    expect((await read()).body.data[0].price).toBe(100);
    await createCategoryViaApi(app, accessToken, { store: 'dream-moto' });
    const after = await read();
    expect(after.headers['x-cache']).toBeUndefined();
    expect(after.body.data[0].price).toBe(250);

    const preflight = await request(app.server)
      .options('/api/cart')
      .set('Origin', 'http://shop.test')
      .set('Access-Control-Request-Method', 'GET');
    expect(preflight.headers['access-control-max-age']).toBe('7200');
  });
});
