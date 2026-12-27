import type { StoreSlug } from '../../domain/types/catalog';
import { offerKey, type SaleOffers } from '../../utils/salePricing';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

/** Every flash sale and deal running now, on one storefront or all. */
export async function loadSaleOffers(
  store?: StoreSlug,
  tx?: PrismaTransactionClient,
): Promise<SaleOffers> {
  const client = tx ?? prisma;
  const now = new Date();
  const running = {
    isActive: true,
    endTime: { gt: now },
    ...(store ? { store: toPrismaStore(store) } : {}),
  };
  const [sales, deals] = await Promise.all([
    client.flashSale.findMany({
      where: { ...running, startTime: { lte: now } },
      select: { store: true, productIds: true, discountPercent: true, endTime: true },
    }),
    client.limitedDeal.findMany({
      where: { ...running, dealPrice: { gt: 0 } },
      select: { store: true, productId: true, dealPrice: true, endTime: true },
    }),
  ]);

  const offers: SaleOffers = new Map();
  const at = (key: string) => {
    const offer = offers.get(key) ?? {};
    offers.set(key, offer);
    return offer;
  };
  for (const s of sales) {
    for (const productId of s.productIds) {
      const offer = at(offerKey(fromPrismaStore(s.store), productId));
      if (!offer.flash || s.discountPercent > offer.flash.percent) {
        offer.flash = { percent: s.discountPercent, endsAt: s.endTime };
      }
    }
  }
  for (const d of deals) {
    const offer = at(offerKey(fromPrismaStore(d.store), d.productId));
    const price = Number(d.dealPrice);
    if (!offer.deal || price < offer.deal.price) {
      offer.deal = { price, endsAt: d.endTime };
    }
  }
  return offers;
}
