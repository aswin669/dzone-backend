import { Prisma, StoreSettings } from '@prisma/client';

import type {
  IStoreSettingsRepository,
  UpsertStoreSettingsData,
} from '../../domain/repositories/IStoreSettingsRepository';
import type { StoreSlug } from '../../domain/types/catalog';
import type {
  PublicStoreSettings,
  StoreSettingsEntity,
} from '../../domain/types/settings';
import { deliveryPriceMode } from '../../utils/deliveryPricing';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import { prisma } from '../prisma';

function mapSettings(row: StoreSettings): StoreSettingsEntity {
  return {
    id: row.id,
    store: fromPrismaStore(row.store),
    storeName: row.storeName,
    tagline: row.tagline,
    supportEmail: row.supportEmail,
    supportPhone: row.supportPhone,
    currency: row.currency,
    currencySymbol: row.currencySymbol,
    freeShippingThreshold: row.freeShippingThreshold,
    standardShippingFee: row.standardShippingFee,
    expressShippingFee: row.expressShippingFee,
    taxPercentage: row.taxPercentage,
    gstin: row.gstin,
    address: row.address,
    gateways: (row.gateways as Record<string, unknown> | null) ?? null,
    notifications:
      (row.notifications as Record<string, unknown> | null) ?? null,
    socialLinks: (row.socialLinks as Record<string, unknown> | null) ?? null,
    affiliateConfig:
      (row.affiliateConfig as Record<string, unknown> | null) ?? null,
    shippingConfig:
      (row.shippingConfig as Record<string, unknown> | null) ?? null,
    updatedAt: row.updatedAt,
  };
}

export class StoreSettingsRepository implements IStoreSettingsRepository {
  async findPublicByStore(
    store: StoreSlug,
  ): Promise<PublicStoreSettings | null> {
    const row = await prisma.storeSettings.findUnique({
      where: { store: toPrismaStore(store) },
      select: {
        store: true,
        storeName: true,
        tagline: true,
        supportEmail: true,
        supportPhone: true,
        currency: true,
        currencySymbol: true,
        freeShippingThreshold: true,
        standardShippingFee: true,
        expressShippingFee: true,
        taxPercentage: true,
        address: true,
        socialLinks: true,
        shippingConfig: true,
      },
    });
    if (!row) return null;

    return {
      store: fromPrismaStore(row.store),
      storeName: row.storeName,
      tagline: row.tagline,
      supportEmail: row.supportEmail,
      supportPhone: row.supportPhone,
      currency: row.currency,
      currencySymbol: row.currencySymbol,
      freeShippingThreshold: row.freeShippingThreshold,
      // 0 tells the storefronts to ask for the courier's price at checkout.
      standardShippingFee: deliveryPriceMode(row) === 'courier' ? 0 : row.standardShippingFee,
      expressShippingFee: row.expressShippingFee,
      taxPercentage: row.taxPercentage,
      address: row.address,
      socialLinks: (row.socialLinks as Record<string, unknown> | null) ?? null,
    };
  }

  async findByStore(store: StoreSlug): Promise<StoreSettingsEntity | null> {
    const row = await prisma.storeSettings.findUnique({
      where: { store: toPrismaStore(store) },
    });
    return row ? mapSettings(row) : null;
  }

  async upsert(
    store: StoreSlug,
    data: UpsertStoreSettingsData,
  ): Promise<StoreSettingsEntity> {
    const prismaStore = toPrismaStore(store);

    const toJson = (val: Record<string, unknown> | null | undefined) => {
      if (val === undefined) return undefined;
      return val === null ? Prisma.JsonNull : (val as Prisma.InputJsonValue);
    };

    const row = await prisma.storeSettings.upsert({
      where: { store: prismaStore },
      update: {
        ...(data.storeName !== undefined ? { storeName: data.storeName } : {}),
        ...(data.tagline !== undefined ? { tagline: data.tagline } : {}),
        ...(data.supportEmail !== undefined
          ? { supportEmail: data.supportEmail }
          : {}),
        ...(data.supportPhone !== undefined
          ? { supportPhone: data.supportPhone }
          : {}),
        ...(data.currency !== undefined ? { currency: data.currency } : {}),
        ...(data.currencySymbol !== undefined
          ? { currencySymbol: data.currencySymbol }
          : {}),
        ...(data.freeShippingThreshold !== undefined
          ? { freeShippingThreshold: data.freeShippingThreshold }
          : {}),
        ...(data.standardShippingFee !== undefined
          ? { standardShippingFee: data.standardShippingFee }
          : {}),
        ...(data.expressShippingFee !== undefined
          ? { expressShippingFee: data.expressShippingFee }
          : {}),
        ...(data.taxPercentage !== undefined
          ? { taxPercentage: data.taxPercentage }
          : {}),
        ...(data.gstin !== undefined ? { gstin: data.gstin } : {}),
        ...(data.address !== undefined ? { address: data.address } : {}),
        ...(data.gateways !== undefined
          ? { gateways: toJson(data.gateways) }
          : {}),
        ...(data.notifications !== undefined
          ? { notifications: toJson(data.notifications) }
          : {}),
        ...(data.socialLinks !== undefined
          ? { socialLinks: toJson(data.socialLinks) }
          : {}),
        ...(data.affiliateConfig !== undefined
          ? { affiliateConfig: toJson(data.affiliateConfig) }
          : {}),
        ...(data.shippingConfig !== undefined
          ? { shippingConfig: toJson(data.shippingConfig) }
          : {}),
      },
      create: {
        store: prismaStore,
        storeName:
          data.storeName ??
          (store === 'dream-moto' ? 'DREAM MOTO' : 'DREAMS DECORE'),
        tagline: data.tagline ?? null,
        supportEmail: data.supportEmail ?? null,
        supportPhone: data.supportPhone ?? null,
        currency: data.currency ?? 'INR',
        currencySymbol: data.currencySymbol ?? '₹',
        freeShippingThreshold:
          data.freeShippingThreshold ?? (store === 'dream-decore' ? 2499 : 999),
        standardShippingFee:
          data.standardShippingFee ?? (store === 'dream-decore' ? 199 : 99),
        expressShippingFee: data.expressShippingFee ?? 199,
        taxPercentage: data.taxPercentage ?? 18,
        gstin: data.gstin ?? null,
        address: data.address ?? null,
        gateways: toJson(data.gateways) ?? Prisma.JsonNull,
        notifications: toJson(data.notifications) ?? Prisma.JsonNull,
        socialLinks: toJson(data.socialLinks) ?? Prisma.JsonNull,
        affiliateConfig: toJson(data.affiliateConfig) ?? Prisma.JsonNull,
        shippingConfig: toJson(data.shippingConfig) ?? Prisma.JsonNull,
      },
    });
    return mapSettings(row);
  }
}
