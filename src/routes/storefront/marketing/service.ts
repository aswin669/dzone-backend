import type {
  CreateBannerData,
  CreateFlashSaleData,
  CreateLimitedDealData,
  IMarketingRepository,
  UpdateBannerData,
  UpdateFlashSaleData,
  UpdateLimitedDealData,
} from '../../../domain/repositories/IMarketingRepository';
import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type { IMarketingService } from '../../../domain/services/IMarketingService';
import type { StoreSlug } from '../../../domain/types/catalog';
import type {
  BannerEntity,
  FlashSaleEntity,
  FlashSaleWithProducts,
  LimitedDealEntity,
} from '../../../domain/types/marketing';
import { BadRequestError, NotFoundError } from '../../../utils/errors';

export class MarketingService implements IMarketingService {
  constructor(
    private readonly marketingRepo: IMarketingRepository,
    private readonly productRepo: IProductRepository,
  ) {}

  // --- PUBLIC ---
  async getActiveBanners(store?: StoreSlug): Promise<BannerEntity[]> {
    return this.marketingRepo.findActiveBanners(new Date(), store);
  }

  async getActiveFlashSales(
    store?: StoreSlug,
  ): Promise<FlashSaleWithProducts[]> {
    return this.marketingRepo.findActiveFlashSales(new Date(), store);
  }

  async getActiveDeals(store?: StoreSlug): Promise<LimitedDealEntity[]> {
    return this.marketingRepo.findActiveDeals(new Date(), store);
  }

  // --- ADMIN BANNERS ---
  async listBanners(
    store?: StoreSlug,
    isActive?: boolean,
  ): Promise<BannerEntity[]> {
    return this.marketingRepo.findAllBanners(store, isActive);
  }

  async createBanner(input: CreateBannerData): Promise<BannerEntity> {
    if (input.startsAt && input.endsAt && input.endsAt < input.startsAt) {
      throw new BadRequestError('endsAt must be after startsAt');
    }
    return this.marketingRepo.createBanner(input);
  }

  async updateBanner(
    id: string,
    input: UpdateBannerData,
  ): Promise<BannerEntity> {
    const existing = await this.marketingRepo.findBannerById(id);
    if (!existing) throw new NotFoundError('Banner not found');
    return this.marketingRepo.updateBanner(id, input);
  }

  async deleteBanner(id: string): Promise<void> {
    const existing = await this.marketingRepo.findBannerById(id);
    if (!existing) throw new NotFoundError('Banner not found');
    await this.marketingRepo.deleteBanner(id);
  }

  // --- ADMIN FLASH SALES ---
  async listFlashSales(
    store?: StoreSlug,
    isActive?: boolean,
  ): Promise<FlashSaleEntity[]> {
    return this.marketingRepo.findAllFlashSales(store, isActive);
  }

  async createFlashSale(input: CreateFlashSaleData): Promise<FlashSaleEntity> {
    if (input.endTime <= input.startTime) {
      throw new BadRequestError('endTime must be after startTime');
    }
    return this.marketingRepo.createFlashSale(input);
  }

  async updateFlashSale(
    id: string,
    input: UpdateFlashSaleData,
  ): Promise<FlashSaleEntity> {
    const existing = await this.marketingRepo.findFlashSaleById(id);
    if (!existing) throw new NotFoundError('Flash sale not found');
    return this.marketingRepo.updateFlashSale(id, input);
  }

  async deleteFlashSale(id: string): Promise<void> {
    const existing = await this.marketingRepo.findFlashSaleById(id);
    if (!existing) throw new NotFoundError('Flash sale not found');
    await this.marketingRepo.deleteFlashSale(id);
  }

  // --- ADMIN LIMITED DEALS ---
  async listDeals(
    store?: StoreSlug,
    isActive?: boolean,
  ): Promise<LimitedDealEntity[]> {
    return this.marketingRepo.findAllDeals(store, isActive);
  }

  async createDeal(input: CreateLimitedDealData): Promise<LimitedDealEntity> {
    const product = await this.productRepo.findById(input.productId);
    if (!product) throw new NotFoundError('Product not found');
    if (product.store !== input.store) {
      throw new BadRequestError(
        `Product belongs to store "${product.store}", not "${input.store}"`,
      );
    }
    return this.marketingRepo.createDeal(input);
  }

  async updateDeal(
    id: string,
    input: UpdateLimitedDealData,
  ): Promise<LimitedDealEntity> {
    const existing = await this.marketingRepo.findDealById(id);
    if (!existing) throw new NotFoundError('Limited deal not found');
    return this.marketingRepo.updateDeal(id, input);
  }

  async deleteDeal(id: string): Promise<void> {
    const existing = await this.marketingRepo.findDealById(id);
    if (!existing) throw new NotFoundError('Limited deal not found');
    await this.marketingRepo.deleteDeal(id);
  }
}
