import request from 'supertest';

import type { StoreSlug } from '../../src/domain/types/catalog';
import type { TestApp } from './build-app';

export async function createCategoryViaApi(
  app: TestApp,
  token: string,
  overrides: Partial<{
    store: StoreSlug;
    name: string;
    slug: string;
    subcategories: string[];
    status: 'Active' | 'Inactive';
    sortOrder: number;
  }> = {},
) {
  const store = overrides.store ?? 'dream-moto';
  const suffix = Math.random().toString(36).slice(2, 7);
  const res = await request(app.server)
    .post('/api/admin/categories')
    .set('Authorization', `Bearer ${token}`)
    .send({
      store,
      name: overrides.name ?? `Helmets ${suffix}`,
      slug: overrides.slug ?? `helmets-${suffix}`,
      subcategories: overrides.subcategories ?? ['Full Face', 'Modular'],
      status: overrides.status ?? 'Active',
      sortOrder: overrides.sortOrder ?? 1,
    })
    .expect(201);

  return res.body.data as { id: string; store: StoreSlug; slug: string };
}

export async function createProductViaApi(
  app: TestApp,
  token: string,
  categoryId: string,
  overrides: Partial<{
    store: StoreSlug;
    name: string;
    slug: string;
    sku: string;
    price: number;
    oldPrice: number;
    stock: number;
    status: 'Active' | 'Draft' | 'Archived';
    isFeatured: boolean;
    isBestseller: boolean;
    subcategory: string;
    variants: Array<{
      size?: string;
      color?: string;
      sku?: string;
      price?: number;
      stock: number;
    }>;
  }> = {},
) {
  const store = overrides.store ?? 'dream-moto';
  const suffix = Math.random().toString(36).slice(2, 7);

  const res = await request(app.server)
    .post('/api/admin/products')
    .set('Authorization', `Bearer ${token}`)
    .send({
      store,
      categoryId,
      subcategory: overrides.subcategory ?? 'Full Face',
      name: overrides.name ?? `Apex Carbon Helmet ${suffix}`,
      slug: overrides.slug ?? `apex-carbon-helmet-${suffix}`,
      sku: overrides.sku ?? `DM-HLM-${suffix.toUpperCase()}`,
      price: overrides.price ?? 299.99,
      oldPrice: overrides.oldPrice ?? 349.99,
      stock: overrides.stock ?? 10,
      status: overrides.status ?? 'Active',
      isFeatured: overrides.isFeatured ?? true,
      isBestseller: overrides.isBestseller ?? false,
      image: 'https://cdn.example.com/helmet.jpg',
      gallery: ['https://cdn.example.com/helmet-2.jpg'],
      sizes: ['M', 'L'],
      colors: ['Matte Black'],
      specs: { 'Safety Standard': 'ECE 22.06' },
      variants: overrides.variants,
    })
    .expect(201);

  return res.body.data as {
    id: string;
    slug: string;
    stock: number;
    variants: Array<{ id: string; size: string | null; color: string | null; stock: number }>;
  };
}
