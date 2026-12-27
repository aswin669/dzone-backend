import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { setupAdminUser } from './helpers/test-users';

/**
 * Phase 1: a flat category list (no subcategories), the publish rule, strict
 * category/storefront placement, storefront assignment (single and bulk)
 * and guarded storefront removal on categories.
 */
describe('Multi-Storefront Catalog (E2E)', () => {
  let app: TestApp;
  let token: string;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  beforeEach(async () => {
    ({ accessToken: token } = await setupAdminUser(app));
  });

  const auth = () => ({ Authorization: `Bearer ${token}` });
  const future = new Date(Date.now() + 86_400_000).toISOString();
  const past = new Date(Date.now() - 86_400_000).toISOString();
  let seq = 0;

  async function createCategory(body: Record<string, unknown>) {
    const res = await request(app.server)
      .post('/api/admin/categories')
      .set(auth())
      .send({ status: 'Active', ...body })
      .expect(201);
    return res.body.data as {
      id: string;
      slug: string;
      stores: string[];
    };
  }

  async function createProduct(body: Record<string, unknown>, expected = 201) {
    seq += 1;
    const res = await request(app.server)
      .post('/api/admin/products')
      .set(auth())
      .send({
        name: `Product ${seq}`,
        slug: `product-${seq}-${Date.now()}`,
        sku: `SKU-${seq}-${Date.now()}`,
        price: 500,
        stock: 5,
        image: 'https://cdn.example.com/p.jpg',
        ...body,
      })
      .expect(expected);
    return res.body;
  }

  it('keeps categories flat: no subcategory endpoint, fields or filters', async () => {
    // Old clients may still send subcategory fields; they are ignored.
    const cat = await createCategory({
      stores: ['dream-moto'],
      name: 'Helmets',
      slug: 'helmets',
      subcategories: ['Full Face', 'Modular'],
    });
    expect(cat).not.toHaveProperty('subcategories');
    expect(cat).not.toHaveProperty('children');
    expect(cat).not.toHaveProperty('parentId');
    expect(await prisma.category.count()).toBe(1);

    await request(app.server)
      .post(`/api/admin/categories/${cat.id}/subcategories`)
      .set(auth())
      .send({ name: 'Open Face' })
      .expect(404);

    const product = (
      await createProduct({
        stores: ['dream-moto'],
        categoryId: cat.id,
        subcategory: 'Modular',
        placements: [{ store: 'dream-moto', categoryId: cat.id, subcategoryId: cat.id }],
      })
    ).data;
    expect(product.categoryId).toBe(cat.id);
    expect(product).not.toHaveProperty('subcategory');
    expect(product).not.toHaveProperty('subcategoryId');
    expect(product.placements).toEqual([
      { store: 'dream-moto', categoryId: cat.id, category: { id: cat.id, name: 'Helmets', slug: 'helmets' } },
    ]);
  });

  it('lets a Draft have no storefront but refuses to publish it until one is chosen', async () => {
    const cat = await createCategory({
      stores: ['d-zone'],
      name: 'Desk',
      slug: 'desk',
    });

    // Default status is published (Active): no storefront → refused.
    await createProduct({ stores: [], categoryId: cat.id }, 400);

    const draft = (
      await createProduct({ stores: [], categoryId: cat.id, status: 'Draft' })
    ).data;
    expect(draft.stores).toEqual([]);
    expect(draft.store).toBeNull();

    await request(app.server)
      .patch(`/api/admin/products/${draft.id}/status`)
      .set(auth())
      .send({ status: 'Active' })
      .expect(400);

    const published = await request(app.server)
      .patch(`/api/admin/products/${draft.id}`)
      .set(auth())
      .send({ stores: ['d-zone'], status: 'Active' })
      .expect(200);
    expect(published.body.data.status).toBe('Active');
    expect(published.body.data.stores).toEqual(['d-zone']);
  });

  it('requires every product storefront to be one of the category’s storefronts', async () => {
    const cat = await createCategory({
      stores: ['dream-moto'],
      name: 'Holders',
      slug: 'holders',
    });
    const body = await createProduct(
      { stores: ['dream-moto', 'd-zone'], categoryId: cat.id },
      400,
    );
    expect(body.details.missingStores).toEqual(['d-zone']);
  });

  it('a flash sale only takes products of its own storefront', async () => {
    const cat = await createCategory({ stores: ['d-zone', 'dream-moto'], name: 'Gloves', slug: 'gloves' });
    const moto = (await createProduct({ name: 'Moto Gloves', stores: ['dream-moto'], categoryId: cat.id })).data;
    const sale = (store: string) =>
      request(app.server).post('/api/admin/flash-sales').set(auth()).send({
        store, name: 'Flash', discountPercent: 10, productIds: [moto.id], startTime: past, endTime: future,
      });
    const refused = await sale('d-zone').expect(400);
    expect(refused.body.message).toContain('Moto Gloves');
    const id = (await sale('dream-moto').expect(201)).body.data.id as string;
    const patch = (body: object) =>
      request(app.server).patch(`/api/admin/flash-sales/${id}`).set(auth()).send(body);
    await patch({ store: 'd-zone' }).expect(400);
    await patch({ isActive: false }).expect(200);
  });

  it('removes a product from one storefront without deleting it, and cleans up that storefront’s deals and flash sales', async () => {
    const cat = await createCategory({
      stores: ['d-zone', 'dream-moto'],
      name: 'Helmet Holders',
      slug: 'helmet-holders',
    });
    const product = (
      await createProduct({
        name: 'Helmet Holder',
        stores: ['d-zone', 'dream-moto'],
        categoryId: cat.id,
      })
    ).data;

    await request(app.server)
      .post('/api/admin/flash-sales')
      .set(auth())
      .send({
        store: 'dream-moto',
        name: 'Moto Flash',
        discountPercent: 10,
        productIds: [product.id],
        startTime: past,
        endTime: future,
      })
      .expect(201);
    await request(app.server)
      .post('/api/admin/deals')
      .set(auth())
      .send({
        store: 'dream-moto',
        productId: product.id,
        dealPrice: 400,
        originalPrice: 500,
        endTime: future,
      })
      .expect(201);

    const res = await request(app.server)
      .patch(`/api/admin/products/${product.id}/storefronts`)
      .set(auth())
      .send({ remove: ['dream-moto'] })
      .expect(200);
    expect(res.body.data.stores).toEqual(['d-zone']);
    expect(res.body.data.stock).toBe(5); // same record, same stock

    const moto = await request(app.server)
      .get('/api/products?store=dream-moto')
      .expect(200);
    expect(moto.body.data.map((p: { id: string }) => p.id)).not.toContain(
      product.id,
    );
    const dzone = await request(app.server)
      .get('/api/products?store=d-zone')
      .expect(200);
    expect(dzone.body.data.map((p: { id: string }) => p.id)).toContain(
      product.id,
    );

    const deal = await prisma.limitedDeal.findFirstOrThrow({
      where: { productId: product.id },
    });
    expect(deal.isActive).toBe(false);
    const sale = await prisma.flashSale.findFirstOrThrow({
      where: { name: 'Moto Flash' },
    });
    expect(sale.productIds).not.toContain(product.id);

    // Cannot add a storefront the category is not on.
    await request(app.server)
      .patch(`/api/admin/products/${product.id}/storefronts`)
      .set(auth())
      .send({ add: ['dream-decore'] })
      .expect(400);

    // Cannot remove the last storefront from a published product.
    await request(app.server)
      .patch(`/api/admin/products/${product.id}/storefronts`)
      .set(auth())
      .send({ remove: ['d-zone'] })
      .expect(400);

    // Add it back.
    const back = await request(app.server)
      .patch(`/api/admin/products/${product.id}/storefronts`)
      .set(auth())
      .send({ add: ['dream-moto'] })
      .expect(200);
    expect(back.body.data.stores).toEqual(['d-zone', 'dream-moto']);
  });

  it('applies bulk storefront changes all-or-nothing', async () => {
    const shared = await createCategory({
      stores: ['d-zone', 'dream-moto'],
      name: 'Organizers',
      slug: 'organizers',
    });
    const motoOnly = await createCategory({
      stores: ['dream-moto'],
      name: 'Bike Bags',
      slug: 'bike-bags',
    });
    const a = (
      await createProduct({ stores: ['dream-moto'], categoryId: shared.id })
    ).data;
    const b = (
      await createProduct({ stores: ['dream-moto'], categoryId: motoOnly.id })
    ).data;

    const failed = await request(app.server)
      .post('/api/admin/products/bulk/storefronts')
      .set(auth())
      .send({ productIds: [a.id, b.id], add: ['d-zone'] })
      .expect(400);
    expect(failed.body.details.errors).toHaveLength(1);
    expect(failed.body.details.errors[0].productId).toBe(b.id);
    const untouched = await prisma.product.findUniqueOrThrow({
      where: { id: a.id },
    });
    expect(untouched.stores).toEqual(['dream_moto']);

    const ok = await request(app.server)
      .post('/api/admin/products/bulk/storefronts')
      .set(auth())
      .send({ productIds: [a.id], add: ['d-zone'] })
      .expect(200);
    expect(ok.body.meta.updated).toBe(1);
    expect(ok.body.data[0].stores).toEqual(['dream-moto', 'd-zone']);
  });

  it('previews and guards removing a storefront from a category', async () => {
    const cat = await createCategory({
      stores: ['d-zone', 'dream-moto'],
      name: 'Utility',
      slug: 'utility',
    });
    await createProduct({ stores: ['d-zone'], categoryId: cat.id });

    const impact = await request(app.server)
      .get(`/api/admin/categories/${cat.id}/impact?store=d-zone`)
      .set(auth())
      .expect(200);
    expect(impact.body.data.productsAffected).toBe(1);
    expect(impact.body.data.publishedOnlyOnThisStore).toBe(1);

    const blocked = await request(app.server)
      .patch(`/api/admin/categories/${cat.id}`)
      .set(auth())
      .send({ stores: ['dream-moto'] })
      .expect(409);
    expect(blocked.body.details.impacts[0].store).toBe('d-zone');

    const ok = await request(app.server)
      .patch(`/api/admin/categories/${cat.id}`)
      .set(auth())
      .send({ stores: ['dream-moto'], confirmStoreRemoval: true })
      .expect(200);
    expect(ok.body.data.stores).toEqual(['dream-moto']);

    // The product still exists; it is simply no longer shown on D-Zone.
    expect(await prisma.product.count({ where: { categoryId: cat.id } })).toBe(1);
  });

  it('serves a category page by slug and filters admin lists by category and stock', async () => {
    const gear = await createCategory({
      stores: ['dream-moto'],
      name: 'Riding Gear',
      slug: 'riding-gear',
    });
    const boots = await createCategory({
      stores: ['dream-moto'],
      name: 'Boots',
      slug: 'boots',
    });
    const jacket = (
      await createProduct({ stores: ['dream-moto'], categoryId: gear.id, stock: 0 })
    ).data;
    await createProduct({ stores: ['dream-moto'], categoryId: boots.id });

    const page = await request(app.server)
      .get(`/api/products?store=dream-moto&category=${gear.slug}`)
      .expect(200);
    expect(page.body.data.map((p: { id: string }) => p.id)).toEqual([jacket.id]);

    const byCategory = await request(app.server)
      .get(`/api/admin/products?categoryId=${boots.id}`)
      .set(auth())
      .expect(200);
    expect(byCategory.body.data).toHaveLength(1);
    expect(byCategory.body.data[0].categoryId).toBe(boots.id);

    const out = await request(app.server)
      .get('/api/admin/products?stock=out')
      .set(auth())
      .expect(200);
    expect(out.body.data.map((p: { id: string }) => p.id)).toEqual([jacket.id]);
  });
});
