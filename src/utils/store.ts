import { StoreType } from '@prisma/client';

export type StoreSlug = 'dream-moto' | 'dream-decore';

export const STORE_SLUGS: readonly StoreSlug[] = [
  'dream-moto',
  'dream-decore',
] as const;

const SLUG_TO_PRISMA: Record<StoreSlug, StoreType> = {
  'dream-moto': StoreType.dream_moto,
  'dream-decore': StoreType.dream_decore,
};

const PRISMA_TO_SLUG: Record<StoreType, StoreSlug> = {
  [StoreType.dream_moto]: 'dream-moto',
  [StoreType.dream_decore]: 'dream-decore',
};

export function toPrismaStore(store: StoreSlug): StoreType {
  return SLUG_TO_PRISMA[store];
}

export function fromPrismaStore(store: StoreType): StoreSlug {
  return PRISMA_TO_SLUG[store];
}

export function computeDiscountPercent(
  price: number,
  oldPrice?: number | null,
): number | null {
  if (!oldPrice || oldPrice <= price) return null;
  return Math.round(((oldPrice - price) / oldPrice) * 100);
}
