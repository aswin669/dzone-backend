import { StoreType } from '@prisma/client';

export type StoreSlug = 'd-zone' | 'dream-moto' | 'dream-decore';

export const STORE_SLUGS: readonly StoreSlug[] = [
  'd-zone',
  'dream-moto',
  'dream-decore',
] as const;

const SLUG_TO_PRISMA: Record<StoreSlug, StoreType> = {
  'd-zone': StoreType.d_zone,
  'dream-moto': StoreType.dream_moto,
  'dream-decore': StoreType.dream_decore,
};

const PRISMA_TO_SLUG: Record<StoreType, StoreSlug> = {
  [StoreType.d_zone]: 'd-zone',
  [StoreType.dream_moto]: 'dream-moto',
  [StoreType.dream_decore]: 'dream-decore',
};

export function toPrismaStore(store: StoreSlug): StoreType {
  return SLUG_TO_PRISMA[store];
}

export function fromPrismaStore(store: StoreType): StoreSlug {
  return PRISMA_TO_SLUG[store];
}

/**
 * Resolves the storefronts a product/category is assigned to.
 * Never invents a storefront: a row with no `stores` and no legacy `store`
 * is assigned to none and must not appear on (or be sold from) any storefront.
 */
export function resolveStoresFromRow(
  stores: StoreType[],
  legacyStore: StoreType | null,
): StoreSlug[] {
  if (stores.length > 0) {
    return stores.map(fromPrismaStore);
  }
  return legacyStore ? [fromPrismaStore(legacyStore)] : [];
}

/** First assigned storefront, or null when the row is assigned to none. */
export function primaryStoreFromRow(
  stores: StoreType[],
  legacyStore: StoreType | null,
): StoreSlug | null {
  return resolveStoresFromRow(stores, legacyStore)[0] ?? null;
}

export function computeDiscountPercent(
  price: number,
  oldPrice?: number | null,
): number | null {
  if (!oldPrice || oldPrice <= price) return null;
  return Math.round(((oldPrice - price) / oldPrice) * 100);
}
