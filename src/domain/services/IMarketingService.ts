import type {
  CreateBannerData,
  CreateFlashSaleData,
  CreateLimitedDealData,
  UpdateBannerData,
  UpdateFlashSaleData,
  UpdateLimitedDealData,
} from '../repositories/IMarketingRepository';
import type { StoreSlug } from '../types/catalog';
import type {
  BannerEntity,
  FlashSaleEntity,
  FlashSaleWithProducts,
  LimitedDealEntity,
} from '../types/marketing';

export interface IMarketingService {
  // Public
  getActiveBanners(store?: StoreSlug): Promise<BannerEntity[]>;
  getActiveFlashSales(store?: StoreSlug): Promise<FlashSaleWithProducts[]>;
  getActiveDeals(store?: StoreSlug): Promise<LimitedDealEntity[]>;

  // Admin Banners
  listBanners(store?: StoreSlug, isActive?: boolean): Promise<BannerEntity[]>;
  createBanner(input: CreateBannerData): Promise<BannerEntity>;
  updateBanner(id: string, input: UpdateBannerData): Promise<BannerEntity>;
  deleteBanner(id: string): Promise<void>;

  // Admin Flash Sales
  listFlashSales(
    store?: StoreSlug,
    isActive?: boolean,
  ): Promise<FlashSaleEntity[]>;
  createFlashSale(input: CreateFlashSaleData): Promise<FlashSaleEntity>;
  updateFlashSale(
    id: string,
    input: UpdateFlashSaleData,
  ): Promise<FlashSaleEntity>;
  deleteFlashSale(id: string): Promise<void>;

  // Admin Limited Deals
  listDeals(
    store?: StoreSlug,
    isActive?: boolean,
  ): Promise<LimitedDealEntity[]>;
  createDeal(input: CreateLimitedDealData): Promise<LimitedDealEntity>;
  updateDeal(id: string, input: UpdateLimitedDealData): Promise<LimitedDealEntity>;
  deleteDeal(id: string): Promise<void>;
}
