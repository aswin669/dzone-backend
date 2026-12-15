import type { FastifyInstance } from 'fastify';

import { STORE_SLUGS, type StoreSlug } from '../utils/store';

/**
 * Record loaders for `storeScopeGuard`: the storefronts a record belongs
 * to, or null when it does not exist (the handler then returns 404).
 */
type Loader = (id: string) => Promise<StoreSlug[] | null>;

export function productStores(fastify: FastifyInstance): Loader {
  return async (id) => (await fastify.di.productRepo.findById(id))?.stores ?? null;
}

export function categoryStores(fastify: FastifyInstance): Loader {
  return async (id) => (await fastify.di.categoryRepo.findById(id))?.stores ?? null;
}

export function orderStores(fastify: FastifyInstance): Loader {
  return async (id) => {
    const order = await fastify.di.orderRepo.findById(id);
    return order ? [order.store] : null;
  };
}

/** A coupon with no store applies on every storefront. */
export function couponStores(fastify: FastifyInstance): Loader {
  return async (id) => {
    const coupon = await fastify.di.couponRepo.findById(id);
    if (!coupon) return null;
    return coupon.store ? [coupon.store] : [...STORE_SLUGS];
  };
}

export function bannerStores(fastify: FastifyInstance): Loader {
  return async (id) => {
    const row = await fastify.di.marketingRepo.findBannerById(id);
    return row ? [row.store] : null;
  };
}

export function flashSaleStores(fastify: FastifyInstance): Loader {
  return async (id) => {
    const row = await fastify.di.marketingRepo.findFlashSaleById(id);
    return row ? [row.store] : null;
  };
}

export function dealStores(fastify: FastifyInstance): Loader {
  return async (id) => {
    const row = await fastify.di.marketingRepo.findDealById(id);
    return row ? [row.store] : null;
  };
}
