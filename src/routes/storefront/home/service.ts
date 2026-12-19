import type { ICategoryRepository } from '../../../domain/repositories/ICategoryRepository';
import type { IMarketingRepository } from '../../../domain/repositories/IMarketingRepository';
import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type {
  HomeCategory,
  HomeCategoryRow,
  HomePriceBand,
  IStorefrontHomeService,
  StorefrontHome,
} from '../../../domain/services/IStorefrontHomeService';
import type { ProductEntity, StoreSlug } from '../../../domain/types/catalog';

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

    const [banners, allCategories, deals, featured, bestsellers, newArrivals, priceCounts] =
      await Promise.all([
        this.marketingRepo.findActiveBanners(new Date(), store),
        this.categoryRepo.findMany({
          store,
          status: 'Active',
          onlyVisible: true,
          onlyActiveProductsCount: true,
        }),
        this.productRepo.findDiscounted(store, ROW_SIZE),
        list({ isFeatured: true }),
        this.productRepo.findBestsellers(ROW_SIZE, store),
        list({ isNewArrival: true }),
        this.productRepo.countAtOrBelowPrices(store, PRICE_CEILINGS),
      ]);

    const categories: HomeCategory[] = allCategories
      .filter((c) => c.parentId === null && (c.productCount ?? 0) > 0)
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
          products: (
            await this.productRepo.findStorefrontMany({
              store,
              category: c.id,
              page: 1,
              limit: ROW_SIZE,
              sort: 'newest',
            })
          ).items,
        })),
      )
    ).filter((row) => row.products.length > 0);

    return {
      store,
      banners,
      categories,
      deals,
      topPicks,
      bestsellers,
      newArrivals: latest,
      priceBands: pickPriceBands(priceCounts),
      categoryRows,
    };
  }
}
