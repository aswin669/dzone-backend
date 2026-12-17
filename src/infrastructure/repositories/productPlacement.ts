import { Prisma, StoreType } from '@prisma/client';

import type { StoreSlug } from '../../domain/types/catalog';
import { toPrismaStore } from '../../utils/store';

/**
 * Where-clauses for "which category is this product in on storefront S".
 *
 * Each product has a placement (category + subcategory) per storefront. A
 * storefront without a placement row falls back to the product's main
 * categoryId / subcategoryId, which keeps rows written by older code (and
 * the seed) working.
 */

const visibleCategory = (store?: StoreType): Prisma.CategoryWhereInput => ({
  status: 'Active',
  isVisible: true,
  ...(store ? { stores: { has: store } } : {}),
});

/** Active product shown on `store`, filed under a visible category there. */
export function visibleOnStore(slug: StoreSlug): Prisma.ProductWhereInput {
  const store = toPrismaStore(slug);
  return {
    status: 'Active',
    stores: { has: store },
    OR: [
      { placements: { some: { store, category: visibleCategory(store) } } },
      { placements: { none: { store } }, category: visibleCategory(store) },
    ],
  };
}

/** Active product filed under a visible category on any storefront. */
export function visibleAnywhere(): Prisma.ProductWhereInput {
  return {
    status: 'Active',
    OR: [
      { category: visibleCategory() },
      { placements: { some: { category: visibleCategory() } } },
    ],
  };
}

/**
 * Products filed under `match` (a top-level category or a subcategory),
 * on `slug` when given, otherwise on any storefront.
 */
export function inCategory(
  match: Prisma.CategoryWhereInput,
  slug?: StoreSlug,
  opts: { visibleSubcategory?: boolean } = {},
): Prisma.ProductWhereInput {
  const sub: Prisma.CategoryWhereInput = opts.visibleSubcategory
    ? { AND: [match, { status: 'Active', isVisible: true }] }
    : match;
  if (!slug) {
    return {
      OR: [
        { category: match },
        { subcategoryRef: sub },
        { placements: { some: { OR: [{ category: match }, { subcategory: sub }] } } },
      ],
    };
  }
  const store = toPrismaStore(slug);
  return {
    OR: [
      { placements: { some: { store, OR: [{ category: match }, { subcategory: sub }] } } },
      {
        placements: { none: { store } },
        OR: [{ category: match }, { subcategoryRef: sub }],
      },
    ],
  };
}

/** Products whose subcategory on `slug` (or anywhere) has this name. */
export function inSubcategoryNamed(name: string, slug?: StoreSlug): Prisma.ProductWhereInput {
  const byName: Prisma.CategoryWhereInput = { name: { equals: name, mode: 'insensitive' } };
  const legacy: Prisma.ProductWhereInput = { subcategory: { equals: name, mode: 'insensitive' } };
  if (!slug) {
    return { OR: [legacy, { placements: { some: { subcategory: byName } } }] };
  }
  const store = toPrismaStore(slug);
  return {
    OR: [
      { placements: { some: { store, subcategory: byName } } },
      { AND: [{ placements: { none: { store } } }, legacy] },
    ],
  };
}

export const placementInclude = {
  placements: {
    select: {
      store: true,
      categoryId: true,
      subcategoryId: true,
      category: { select: { id: true, name: true, slug: true } },
      subcategory: { select: { id: true, name: true, slug: true } },
    },
  },
} satisfies Prisma.ProductInclude;

/**
 * Product counts per category id: products filed under it (or under it as
 * subcategory), on `store` when given. Uses the same fallback as above.
 */
export async function countProductsByCategory(
  client: Prisma.TransactionClient | { $queryRaw: Prisma.TransactionClient['$queryRaw'] },
  categoryIds: string[],
  opts: { store?: StoreSlug; onlyActive?: boolean } = {},
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (categoryIds.length === 0) return out;
  // Raw SQL compares with the database value ('d-zone'), which is the slug.
  const storeCast = opts.store ? Prisma.sql`${opts.store}::"StoreType"` : null;

  const productFilter = Prisma.join(
    [
      Prisma.sql`TRUE`,
      ...(opts.onlyActive ? [Prisma.sql`p."status" = 'Active'`] : []),
      ...(storeCast ? [Prisma.sql`${storeCast} = ANY(p."stores")`] : []),
    ],
    ' AND ',
  );
  const placementStore = storeCast ? Prisma.sql`AND pp."store" = ${storeCast}` : Prisma.empty;

  const rows = await client.$queryRaw<Array<{ cid: string; n: number }>>`
    WITH prod AS (SELECT p."id", p."categoryId", p."subcategoryId" FROM "products" p WHERE ${productFilter}),
    filed AS (
      SELECT pp."categoryId" AS cid, pp."productId" AS pid
        FROM "product_placements" pp JOIN prod ON prod."id" = pp."productId"
        WHERE TRUE ${placementStore}
      UNION ALL
      SELECT pp."subcategoryId", pp."productId"
        FROM "product_placements" pp JOIN prod ON prod."id" = pp."productId"
        WHERE pp."subcategoryId" IS NOT NULL ${placementStore}
      UNION ALL
      SELECT prod."categoryId", prod."id" FROM prod
        WHERE NOT EXISTS (SELECT 1 FROM "product_placements" pp WHERE pp."productId" = prod."id" ${placementStore})
      UNION ALL
      SELECT prod."subcategoryId", prod."id" FROM prod
        WHERE prod."subcategoryId" IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM "product_placements" pp WHERE pp."productId" = prod."id" ${placementStore})
    )
    SELECT cid, COUNT(DISTINCT pid)::int AS n FROM filed
    WHERE cid IN (${Prisma.join(categoryIds)})
    GROUP BY cid`;
  for (const r of rows) out.set(r.cid, Number(r.n));
  return out;
}
