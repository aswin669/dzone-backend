import type { ICategoryRepository } from '../../../domain/repositories/ICategoryRepository';
import type { IMarketingRepository } from '../../../domain/repositories/IMarketingRepository';
import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type {
  HomeCategory,
  HomeCategoryRow,
  HomePriceBand,
  HomeSale,
  IStorefrontHomeService,
  StorefrontHome,
} from '../../../domain/services/IStorefrontHomeService';
import type { ProductEntity, StoreSlug } from '../../../domain/types/catalog';
import { withSalePrice } from '../../../utils/salePricing';

/** Candidate "Under ₹N" ceilings, smallest first. */
export const PRICE_CEILINGS = [99, 199, 299, 499, 999, 1499, 1999, 2999, 4999, 9999];
const MAX_PRICE_BANDS = 4;
const ROW_SIZE = 12;
const CATEGORY_ROWS = 3;

/**
 * Up to four ceilings, smallest first, where each one adds products the
 * previous didn't. A store of ₹800+ products gets "Under ₹999" upward, not
 * three empty bands.
 */
export function pickPriceBands(counts: Map<number, number>): HomePriceBand[] {
  const bands: HomePriceBand[] = [];
  let previous = 0;
  for (const max of PRICE_CEILINGS) {
    const productCount = counts.get(max) ?? 0;
    if (productCount > previous) {
      bands.push({ max, productCount });
      previous = productCount;
      if (bands.length === MAX_PRICE_BANDS) break;
    }
  }
  return bands;
}

export class StorefrontHomeService implements IStorefrontHomeService {
  constructor(
    private readonly productRepo: IProductRepository,
    private readonly categoryRepo: ICategoryRepository,
    private readonly marketingRepo: IMarketingRepository,
  ) {}

  async getHome(store: StoreSlug): Promise<StorefrontHome> {
    const list = (extra: { isFeatured?: boolean; isNewArrival?: boolean; sort?: 'rating' | 'newest' }) =>
      this.productRepo
        .findStorefrontMany({ store, page: 1, limit: ROW_SIZE, sort: extra.sort ?? 'newest', ...extra })
        .then((r) => r.items);

    const now = new Date();
    const offersLoad = this.marketingRepo.findSaleOffers(store);
    const [
      offers,
      flashSales,
      limitedDeals,
      banners,
      allCategories,
      discounted,
      featured,
      bestsellers,
      newArrivals,
      priceCounts,
    ] =
      await Promise.all([
        offersLoad,
        this.marketingRepo.findActiveFlashSales(now, store),
        this.marketingRepo.findActiveDeals(now, store),
        this.marketingRepo.findActiveBanners(now, store),
        this.categoryRepo.findMany({
          store,
          status: 'Active',
          onlyVisible: true,
          onlyActiveProductsCount: true,
        }),
        offersLoad.then((o) =>
          this.productRepo.findDiscounted(store, [...o.keys()].map((k) => k.slice(store.length + 1))),
        ),
        list({ isFeatured: true }),
        this.productRepo.findBestsellers(ROW_SIZE, store),
        list({ isNewArrival: true }),
        this.productRepo.countAtOrBelowPrices(store, PRICE_CEILINGS),
      ]);

    const priced = (products: ProductEntity[]) =>
      products.map((p) => withSalePrice(p, store, offers));
    const saving = (p: ProductEntity) => (p.oldPrice ? 1 - p.price / p.oldPrice : 0);
    const reduced = priced(discounted).sort((a, b) => saving(b) - saving(a));

    // Only products shoppers can see here, and only while the price is lower.
    const onSale = new Map(reduced.filter((p) => p.saleEndsAt).map((p) => [p.id, p]));
    const pick = (ids: string[]) =>
      [...new Set(ids)].map((id) => onSale.get(id)).filter((p): p is ProductEntity => !!p);
    const sales: HomeSale[] = [
      ...flashSales.map((s) => ({
        id: s.id,
        name: s.name,
        discountPercent: s.discountPercent,
        endsAt: s.endTime,
        products: pick(s.productIds),
      })),
      ...(limitedDeals.length > 0
        ? [
            {
              id: 'deals',
              name: 'Limited-time deals',
              discountPercent: null,
              // Sorted by end time: the first to finish.
              endsAt: (limitedDeals.find((d) => onSale.has(d.productId)) ?? limitedDeals[0]).endTime,
              products: pick(limitedDeals.map((d) => d.productId)),
            },
          ]
        : []),
    ].filter((s) => s.products.length > 0);

    const categories: HomeCategory[] = allCategories
      .filter((c) => (c.productCount ?? 0) > 0)
      .map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        icon: c.icon,
        image: c.image,
        productCount: c.productCount ?? 0,
      }));

    const topPicks: ProductEntity[] = featured.length > 0 ? featured : await list({ sort: 'rating' });
    // When nothing is flagged new, the newest products stand in.
    const latest = newArrivals.length > 0 ? newArrivals : await list({ sort: 'newest' });

    const biggest = [...categories]
      .sort((a, b) => b.productCount - a.productCount)
      .slice(0, CATEGORY_ROWS);
    const categoryRows: HomeCategoryRow[] = (
      await Promise.all(
        biggest.map(async (c) => ({
          category: { id: c.id, name: c.name, slug: c.slug },
          products: priced(
            (
              await this.productRepo.findStorefrontMany({
                store,
                category: c.id,
                page: 1,
                limit: ROW_SIZE,
                sort: 'newest',
              })
            ).items,
          ),
        })),
      )
    ).filter((row) => row.products.length > 0);

    return {
      store,
      banners,
      categories,
      sales,
      deals: reduced.filter((p) => saving(p) > 0).slice(0, ROW_SIZE),
      topPicks: priced(topPicks),
      bestsellers: priced(bestsellers),
      newArrivals: priced(latest),
      priceBands: pickPriceBands(priceCounts),
      categoryRows,
    };
  }
}
