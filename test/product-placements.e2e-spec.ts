import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { setupAdminUser } from './helpers/test-users';

/** One product, a different category on each storefront it is ticked for. */
describe('Per-store product placements (E2E)', () => {
  let app: TestApp;
  let token: string;
  let seq = 0;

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

  async function category(stores: string[], name: string, subs: string[] = []) {
    seq += 1;
    const res = await request(app.server)
      .post('/api/admin/categories')
      .set(auth())
      .send({
        stores,
        name,
        slug: `${name.toLowerCase().replace(/\s+/g, '-')}-${seq}`,
        status: 'Active',
        subcategories: subs,
      })
      .expect(201);
    return res.body.data as {
      id: string;
      slug: string;
      children: Array<{ id: string; name: string }>;
    };
  }

  async function product(body: Record<string, unknown>, expected = 201) {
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
        status: 'Active',
        ...body,
      })
      .expect(expected);
    return res.body.data as {
      id: string;
      categoryId: string;
      placements: Array<{ store: string; categoryId: string }>;
    };
  }

  const list = async (store: string, category?: string) => {
    const q = category ? `&category=${category}` : '';
    const res = await request(app.server)
      .get(`/api/products?store=${store}${q}`)
      .expect(200);
    return (res.body.data.items ?? res.body.data) as Array<{
      id: string;
      category?: { slug?: string } | string;
      categoryId?: string;
    }>;
  };

  it('files one product under a different category on each ticked store', async () => {
    const moto = await category(['dream-moto'], 'Moto Gear');
    const dzone = await category(['d-zone'], 'Dzone Picks');

    const p = await product({
      stores: ['dream-moto', 'd-zone'],
      categoryId: moto.id,
      placements: [
        { store: 'dream-moto', categoryId: moto.id },
        { store: 'd-zone', categoryId: dzone.id },
      ],
    });
    expect(p.placements).toHaveLength(2);

    // Visible in each store's own category, and only there.
    expect((await list('dream-moto', moto.slug)).map((x) => x.id)).toContain(p.id);
    expect((await list('d-zone', dzone.slug)).map((x) => x.id)).toContain(p.id);
    expect((await list('d-zone', moto.slug)).map((x) => x.id)).not.toContain(p.id);
    expect((await list('dream-moto', dzone.slug)).map((x) => x.id)).not.toContain(p.id);

    // Storefront category counts follow the store's placement.
    const dz = await request(app.server).get('/api/categories?store=d-zone').expect(200);
    expect(dz.body.data.find((c: { id: string }) => c.id === dzone.id).productCount).toBe(1);
    const dm = await request(app.server).get('/api/categories?store=dream-moto').expect(200);
    expect(dm.body.data.find((c: { id: string }) => c.id === moto.id).productCount).toBe(1);
  });

  it('falls back to the main category on stores without a placement', async () => {
    const both = await category(['dream-moto', 'd-zone'], 'Shared Things');
    const p = await product({ stores: ['dream-moto', 'd-zone'], categoryId: both.id });
    expect(p.placements.map((x) => x.store).sort()).toEqual(['d-zone', 'dream-moto']);
    expect((await list('d-zone', both.slug)).map((x) => x.id)).toContain(p.id);
    expect((await list('dream-moto', both.slug)).map((x) => x.id)).toContain(p.id);
  });

  it('rejects a category that is not on that store', async () => {
    const moto = await category(['dream-moto'], 'Moto Only');
    await product(
      {
        stores: ['dream-moto', 'd-zone'],
        categoryId: moto.id,
        placements: [{ store: 'd-zone', categoryId: moto.id }],
      },
      400,
    );
  });

  it('updates one store placement and keeps the others', async () => {
    const moto = await category(['dream-moto'], 'Moto Two');
    const dzA = await category(['d-zone'], 'Dz A');
    const dzB = await category(['d-zone'], 'Dz B');
    const p = await product({
      stores: ['dream-moto', 'd-zone'],
      categoryId: moto.id,
      placements: [
        { store: 'dream-moto', categoryId: moto.id },
        { store: 'd-zone', categoryId: dzA.id },
      ],
    });

    const res = await request(app.server)
      .patch(`/api/admin/products/${p.id}`)
      .set(auth())
      .send({ placements: [{ store: 'd-zone', categoryId: dzB.id }] })
      .expect(200);
    const byStore = Object.fromEntries(
      (res.body.data.placements as Array<{ store: string; categoryId: string }>).map((x) => [
        x.store,
        x.categoryId,
      ]),
    );
    expect(byStore['d-zone']).toBe(dzB.id);
    expect(byStore['dream-moto']).toBe(moto.id);
    expect((await list('d-zone', dzA.slug)).map((x) => x.id)).not.toContain(p.id);
    expect((await list('d-zone', dzB.slug)).map((x) => x.id)).toContain(p.id);
  });

  it('refuses to delete a category that a store placement still uses', async () => {
    const moto = await category(['dream-moto'], 'Moto Three');
    const dz = await category(['d-zone'], 'Dz Guarded');
    await product({
      stores: ['dream-moto', 'd-zone'],
      categoryId: moto.id,
      placements: [
        { store: 'dream-moto', categoryId: moto.id },
        { store: 'd-zone', categoryId: dz.id },
      ],
    });
    const res = await request(app.server)
      .delete(`/api/admin/categories/${dz.id}`)
      .set(auth());
    expect([400, 409]).toContain(res.status);
  });
});
