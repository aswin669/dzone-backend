import type { ProductEntity, StoreSlug } from '../domain/types/catalog';
import { computeDiscountPercent } from './store';

/**
 * Flash sales and limited deals, applied the same way everywhere a price is
 * shown or charged (lists, product pages, wishlist, cart, delivery quote,
 * order), so the customer pays the price they saw.
 */
export interface SaleOffer {
  /** Biggest running flash sale on the product. */
  flash?: { percent: number; endsAt: Date };
  /** Cheapest running deal: a price for the product itself. */
  deal?: { price: number; endsAt: Date };
}

/** Running offers by storefront and product; see `offerFor`. */
export type SaleOffers = Map<string, SaleOffer>;

export const offerKey = (store: StoreSlug, productId: string) =>
  `${store}|${productId}`;

export function offerFor(
  offers: SaleOffers,
  store: StoreSlug | null | undefined,
  productId: string,
): SaleOffer | undefined {
  return store ? offers.get(offerKey(store, productId)) : undefined;
}

/**
 * What `price` becomes under the offer: the lower of the two, in whole
 * rupees, at least ₹1 and never above the normal price. `productPrice` is the
 * product's own price: a deal price is meant for that, so an option priced
 * differently (a pack of 4) gets the same proportion off.
 */
export function salePrice(
  price: number,
  productPrice: number,
  offer: SaleOffer | undefined,
): number {
  if (!offer || price <= 0) return price;
  const candidates: number[] = [];
  if (offer.flash) {
    candidates.push(Math.round(price * (1 - offer.flash.percent / 100)));
  }
  if (offer.deal && productPrice > 0) {
    candidates.push(
      price === productPrice
        ? offer.deal.price
        : Math.round((price * offer.deal.price) / productPrice),
    );
  }
  return Math.min(price, ...candidates.map((c) => Math.max(1, c)));
}

type Priced = Pick<ProductEntity, 'id' | 'price' | 'oldPrice' | 'discount'> & {
  variants?: ProductEntity['variants'];
};

/**
 * The product as a shopper sees it on `store`: sale price as `price`, the
 * normal price (or the higher M.R.P.) as `oldPrice`.
 */
export function withSalePrice<T extends Priced>(
  product: T,
  store: StoreSlug | null | undefined,
  offers: SaleOffers,
): T & { saleEndsAt?: Date } {
  const offer = offerFor(offers, store, product.id);
  if (!offer) return product;
  const price = salePrice(product.price, product.price, offer);
  if (price >= product.price) return product;

  const oldPrice = Math.max(product.oldPrice ?? 0, product.price);
  const byDeal = offer.deal !== undefined && Math.max(1, offer.deal.price) <= price;
  return {
    ...product,
    price,
    oldPrice,
    discount: computeDiscountPercent(price, oldPrice),
    ...(product.variants
      ? {
          variants: product.variants.map((v) => ({
            ...v,
            price: v.price === null ? null : salePrice(v.price, product.price, offer),
          })),
        }
      : {}),
    saleEndsAt: byDeal ? offer.deal!.endsAt : offer.flash!.endsAt,
  };
}
