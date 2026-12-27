import type { SaleOffers } from '../../utils/salePricing';
import type { PrismaTransactionClient } from '../../utils/transaction';
import type { StoreSlug } from '../types/catalog';
import type {
  BannerEntity,
  FlashSaleEntity,
  FlashSaleWithProducts,
  LimitedDealEntity,
} from '../types/marketing';

export interface CreateBannerData {
  store: StoreSlug;
  title: string;
  subtitle?: string | null;
  ctaText?: string | null;
  ctaUrl?: string | null;
  desktopImage: string;
  mobileImage?: string | null;
  sortOrder?: number;
  isActive?: boolean;
  schedule?: string | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
}

export type UpdateBannerData = Partial<CreateBannerData>;

export interface CreateFlashSaleData {
  store: StoreSlug;
  name: string;
  discountPercent: number;
  productIds?: string[];
  startTime: Date;
  endTime: Date;
  isActive?: boolean;
}

export type UpdateFlashSaleData = Partial<CreateFlashSaleData>;

export interface CreateLimitedDealData {
  store: StoreSlug;
  productId: string;
  dealPrice: number;
  originalPrice: number;
  endTime: Date;
  isActive?: boolean;
  stockClaimed?: number;
}

export type UpdateLimitedDealData = Partial<CreateLimitedDealData>;

export interface IMarketingRepository {
  // Banners
  findActiveBanners(now: Date, store?: StoreSlug): Promise<BannerEntity[]>;
  findAllBanners(store?: StoreSlug, isActive?: boolean): Promise<BannerEntity[]>;
  findBannerById(id: string): Promise<BannerEntity | null>;
  createBanner(data: CreateBannerData): Promise<BannerEntity>;
  updateBanner(id: string, data: UpdateBannerData): Promise<BannerEntity>;
  deleteBanner(id: string): Promise<void>;

  // Flash Sales
  findActiveFlashSales(
    now: Date,
    store?: StoreSlug,
  ): Promise<FlashSaleWithProducts[]>;
  findAllFlashSales(
    store?: StoreSlug,
    isActive?: boolean,
  ): Promise<FlashSaleEntity[]>;
  findFlashSaleById(id: string): Promise<FlashSaleEntity | null>;
  createFlashSale(data: CreateFlashSaleData): Promise<FlashSaleEntity>;
  updateFlashSale(
    id: string,
    data: UpdateFlashSaleData,
  ): Promise<FlashSaleEntity>;
  deleteFlashSale(id: string): Promise<void>;

  // Limited Deals
  findActiveDeals(now: Date, store?: StoreSlug): Promise<LimitedDealEntity[]>;
  findAllDeals(
    store?: StoreSlug,
    isActive?: boolean,
  ): Promise<LimitedDealEntity[]>;
  findDealById(id: string): Promise<LimitedDealEntity | null>;
  createDeal(data: CreateLimitedDealData): Promise<LimitedDealEntity>;
  updateDeal(id: string, data: UpdateLimitedDealData): Promise<LimitedDealEntity>;
  deleteDeal(id: string): Promise<void>;

  // SALE PRICES
  /** Flash sales and deals running now, on one storefront or all. */
  findSaleOffers(store?: StoreSlug, tx?: PrismaTransactionClient): Promise<SaleOffers>;
}
