import type { ProductEntity, StoreSlug } from '../types/catalog';
import type { BannerEntity } from '../types/marketing';

export interface HomeCategory {
  id: string;
  name: string;
  slug: string;
  icon: string | null;
  image: string | null;
  productCount: number;
}

/** "Under ₹N": products shown on the store priced at most `max`. */
export interface HomePriceBand {
  max: number;
  productCount: number;
}

export interface HomeCategoryRow {
  category: { id: string; name: string; slug: string };
  products: ProductEntity[];
}

/** Everything a storefront's home page shows, in one response. */
export interface StorefrontHome {
  store: StoreSlug;
  /** Active, in-schedule banners, by sortOrder. */
  banners: BannerEntity[];
  /** Top-level categories with at least one product, by sortOrder. */
  categories: HomeCategory[];
  /** Priced below their old price, biggest saving first. */
  deals: ProductEntity[];
  /** Featured products; best rated when none are featured. */
  topPicks: ProductEntity[];
  bestsellers: ProductEntity[];
  newArrivals: ProductEntity[];
  priceBands: HomePriceBand[];
  /** Products of the largest categories, one row each. */
  categoryRows: HomeCategoryRow[];
}

export interface IStorefrontHomeService {
  getHome(store: StoreSlug): Promise<StorefrontHome>;
}
