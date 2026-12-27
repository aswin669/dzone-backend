import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { customerAuthHeader, setupAdminUser } from './helpers/test-users';

/**
 * Phase 2: permission catalog (with legacy module keys), brand-scoped
 * admins (allowedStores) and cart origin storefront.
 */
describe('Admin permissions, storefront scope and cart origin (E2E)', () => {
  let app: TestApp;
  let superToken: string;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  beforeEach(async () => {
    ({ accessToken: superToken } = await setupAdminUser(app));
  });

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  let seq = 0;

  async function createAdmin(
    permissions: string[],
    allowedStores: string[] = [],
  ): Promise<string> {
    seq += 1;
    const role = await request(app.server)
      .post('/api/admin/roles')
      .set(bearer(superToken))
      .send({ name: `Role ${seq}`, permissions })
      .expect(201);
    const email = `ops${seq}@dzone.test`;
    await request(app.server)
      .post('/api/admin/users')
      .set(bearer(superToken))
      .send({
        name: `Operator ${seq}`,
        email,
        password: 'Operator123!',
        roleId: role.body.data.id,
        allowedStores,
      })
      .expect(201);
    const login = await request(app.server)
      .post('/api/admin/auth/login')
      .send({ email, password: 'Operator123!' })
      .expect(200);
    return login.body.data.accessToken as string;
  }

  async function createCategory(stores: string[]) {
    seq += 1;
    const res = await request(app.server)
      .post('/api/admin/categories')
      .set(bearer(superToken))
      .send({ name: `Cat ${seq}`, slug: `cat-${seq}`, stores, status: 'Active' })
      .expect(201);
    return res.body.data as { id: string };
  }

  async function createProduct(categoryId: string, stores: string[], price = 500) {
    seq += 1;
    const res = await request(app.server)
      .post('/api/admin/products')
      .set(bearer(superToken))
      .send({
        name: `Product ${seq}`,
        slug: `product-${seq}`,
        sku: `SKU-${seq}`,
        price,
        stock: 10,
        image: 'https://cdn.example.com/p.jpg',
        categoryId,
        stores,
      })
      .expect(201);
    return res.body.data as { id: string; stores: string[] };
  }

  it('exposes the permission catalog, rejects unknown keys and keeps legacy module keys working', async () => {
    const catalog = await request(app.server)
      .get('/api/admin/roles/permissions')
      .set(bearer(superToken))
      .expect(200);
    expect(catalog.body.data.map((p: { key: string }) => p.key)).toContain(
      'catalog.write',
    );

    await request(app.server)
      .post('/api/admin/roles')
      .set(bearer(superToken))
      .send({ name: 'Bad', permissions: ['catalog.teleport'] })
      .expect(400);

    const cat = await createCategory(['d-zone']);

    // Legacy "catalog" grants read and write, as before.
    const legacy = await createAdmin(['catalog']);
    await request(app.server)
      .get('/api/admin/products')
      .set(bearer(legacy))
      .expect(200);
    await request(app.server)
      .post('/api/admin/products')
      .set(bearer(legacy))
      .send({
        name: 'Legacy',
        slug: 'legacy',
        sku: 'LEG-1',
        price: 10,
        image: 'https://cdn.example.com/p.jpg',
        categoryId: cat.id,
        stores: ['d-zone'],
      })
      .expect(201);
    // ...and inventory, which used to sit under "catalog".
    await request(app.server)
      .get('/api/admin/inventory/movements')
      .set(bearer(legacy))
      .expect(200);

    // Read-only role.
    const reader = await createAdmin(['catalog.read']);
    await request(app.server)
      .get('/api/admin/products')
      .set(bearer(reader))
      .expect(200);
    await request(app.server)
      .post('/api/admin/products')
      .set(bearer(reader))
      .send({ name: 'Nope' })
      .expect(403);
    await request(app.server)
      .get('/api/admin/orders')
      .set(bearer(reader))
      .expect(403);

    const me = await request(app.server)
      .get('/api/admin/auth/me')
      .set(bearer(reader))
      .expect(200);
    expect(me.body.data.effectivePermissions).toEqual(['catalog.read']);
    expect(me.body.data.allowedStores).toEqual([]);
  });

  it('keeps a brand-scoped admin inside their storefront', async () => {
    const shared = await createCategory(['d-zone', 'dream-moto']);
    const motoOnly = await createProduct(shared.id, ['dream-moto']);
    const dzoneOnly = await createProduct(shared.id, ['d-zone']);
    const both = await createProduct(shared.id, ['d-zone', 'dream-moto']);

    const moto = await createAdmin(['catalog', 'orders'], ['dream-moto']);

    const me = await request(app.server)
      .get('/api/admin/auth/me')
      .set(bearer(moto))
      .expect(200);
    expect(me.body.data.allowedStores).toEqual(['dream-moto']);

    // List without ?store= is pinned to their only storefront.
    const list = await request(app.server)
      .get('/api/admin/products')
      .set(bearer(moto))
      .expect(200);
    const ids = list.body.data.map((p: { id: string }) => p.id).sort();
    expect(ids).toEqual([motoOnly.id, both.id].sort());

    await request(app.server)
      .get('/api/admin/products?store=d-zone')
      .set(bearer(moto))
      .expect(403);

    // Records: read needs one shared storefront, write needs all.
    await request(app.server)
      .get(`/api/admin/products/${dzoneOnly.id}`)
      .set(bearer(moto))
      .expect(403);
    await request(app.server)
      .get(`/api/admin/products/${both.id}`)
      .set(bearer(moto))
      .expect(200);
    const blocked = await request(app.server)
      .patch(`/api/admin/products/${both.id}`)
      .set(bearer(moto))
      .send({ price: 1 })
      .expect(403);
    expect(blocked.body.message).toMatch(/d-zone/);
    await request(app.server)
      .patch(`/api/admin/products/${motoOnly.id}`)
      .set(bearer(moto))
      .send({ price: 1 })
      .expect(200);

    // Cannot place a product on a storefront they do not manage.
    await request(app.server)
      .post('/api/admin/products')
      .set(bearer(moto))
      .send({
        name: 'X',
        slug: 'x-dz',
        sku: 'X-DZ',
        price: 1,
        image: 'https://cdn.example.com/p.jpg',
        categoryId: shared.id,
        stores: ['d-zone'],
      })
      .expect(403);

    // May take their own storefront off a shared product...
    const removed = await request(app.server)
      .patch(`/api/admin/products/${both.id}/storefronts`)
      .set(bearer(moto))
      .send({ remove: ['dream-moto'] })
      .expect(200);
    expect(removed.body.data.stores).toEqual(['d-zone']);
    // ...but not someone else's.
    await request(app.server)
      .patch(`/api/admin/products/${motoOnly.id}/storefronts`)
      .set(bearer(moto))
      .send({ add: ['d-zone'] })
      .expect(403);

    // Orders follow the order's storefront (D-Zone needs a signed-in customer).
    const order = await request(app.server)
      .post('/api/orders')
      .set(await customerAuthHeader(app))
      .send({
        customerName: 'Asha Menon',
        customerEmail: 'asha@dzone.test',
        customerPhone: '+919800000000',
        shippingAddress: {
          line1: '12 Marine Drive',
          city: 'Kochi',
          state: 'KL',
          postalCode: '682001',
          country: 'India',
        },
        paymentMethod: 'COD',
        originStore: 'd-zone',
        items: [{ productId: dzoneOnly.id, qty: 1 }],
      })
      .expect(201);
    const dzOrderId = order.body.data.orders[0].id as string;
    await request(app.server)
      .get(`/api/admin/orders/${dzOrderId}`)
      .set(bearer(moto))
      .expect(403);
    await request(app.server)
      .get(`/api/admin/orders/${dzOrderId}`)
      .set(bearer(superToken))
      .expect(200);

    // Admins on several storefronts must pick one for lists.
    const twoStores = await createAdmin(['catalog'], ['d-zone', 'dream-moto']);
    await request(app.server)
      .get('/api/admin/products')
      .set(bearer(twoStores))
      .expect(403);
    await request(app.server)
      .get('/api/admin/products?store=d-zone')
      .set(bearer(twoStores))
      .expect(200);
  });

  it('coupons: all-store coupons are for unscoped admins, listed and valid on every store', async () => {
    const coupon = (code: string, store: string | null, over = {}) => ({
      code, store, type: 'PERCENTAGE', value: 10, expiryDate: '2099-01-01', ...over,
    });
    const create = (token: string, body: object) =>
      request(app.server).post('/api/admin/coupons').set(bearer(token)).send(body);
    const moto = await createAdmin(['marketing.read', 'marketing.write'], ['dream-moto']);

    const all = (await create(superToken, coupon('EVERYONE10', null)).expect(201)).body.data;
    expect(all).toMatchObject({ store: null, influencerId: null });
    await create(superToken, coupon('TOOMUCH', null, { value: 101 })).expect(400);
    await create(moto, coupon('MOTOALL', null)).expect(403);
    await create(moto, coupon('MOTOZONE', 'd-zone')).expect(403);
    const own = (await create(moto, coupon('MOTO10', 'dream-moto')).expect(201)).body.data;
    const patch = (body: object) =>
      request(app.server).patch(`/api/admin/coupons/${own.id}`).set(bearer(moto)).send(body);
    await patch({ store: null }).expect(403);
    await patch({ isActive: true }).expect(200);

    const listed = async (store: string) =>
      (await request(app.server).get(`/api/admin/coupons?store=${store}`).set(bearer(superToken)).expect(200))
        .body.data.map((c: { code: string }) => c.code).sort();
    expect(await listed('dream-moto')).toEqual(['EVERYONE10', 'MOTO10']);
    expect(await listed('d-zone')).toEqual(['EVERYONE10']);

    for (const store of ['d-zone', 'dream-moto', 'dream-decore']) {
      const check = (code: string) =>
        request(app.server).post('/api/coupons/validate').send({ code, store, subtotal: 1000 });
      expect((await check('everyone10').expect(200)).body.data.discount).toBe(100);
      await check('MOTO10').expect(store === 'dream-moto' ? 200 : 400);
    }
  });

  it('records the storefront a cart item was added from and rejects products not sold there', async () => {
    const cat = await createCategory(['d-zone', 'dream-moto']);
    const motoOnly = await createProduct(cat.id, ['dream-moto'], 300);
    const both = await createProduct(cat.id, ['d-zone', 'dream-moto'], 200);
    const guest = { 'x-cart-id': 'guest-phase2-cart' };

    const rejected = await request(app.server)
      .post('/api/cart/items')
      .set(guest)
      .send({ productId: motoOnly.id, qty: 1, store: 'd-zone' })
      .expect(400);
    expect(rejected.body.message).toMatch(/not available on this storefront/);

    await request(app.server)
      .post('/api/cart/items?store=dream-moto')
      .set(guest)
      .send({ productId: both.id, qty: 1 })
      .expect(201);
    const cart = await request(app.server)
      .post('/api/cart/items')
      .set(guest)
      .send({ productId: motoOnly.id, qty: 2, store: 'dream-moto' })
      .expect(201);

    const items = cart.body.data.items as Array<{
      productId: string;
      originStore: string | null;
    }>;
    expect(items.find((i) => i.productId === both.id)?.originStore).toBe(
      'dream-moto',
    );
    expect(items.find((i) => i.productId === motoOnly.id)?.originStore).toBe(
      'dream-moto',
    );
    // "both" lists d-zone first, but was added on Dream Moto: subtotals
    // follow the origin storefront.
    expect(cart.body.data.storeSubtotals).toEqual({
      'd-zone': 0,
      'dream-moto': 800,
      'dream-decore': 0,
    });

    const stored = await prisma.cartItem.findMany({ select: { originStore: true } });
    expect(stored.map((s) => s.originStore)).toEqual(['dream_moto', 'dream_moto']);
  });
});
