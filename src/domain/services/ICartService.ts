import type { CartEntity, CartIdentity } from '../types/cart';
import type { StoreSlug } from '../types/catalog';

export interface AddCartItemInput {
  productId: string;
  size?: string | null;
  color?: string | null;
  qty: number;
  /** Storefront the shopper is on; the product must be sold there. */
  store?: StoreSlug;
}

export interface ICartService {
  getCart(identity: CartIdentity, store?: StoreSlug): Promise<CartEntity>;
  addItem(identity: CartIdentity, input: AddCartItemInput): Promise<CartEntity>;
  updateItemQty(
    identity: CartIdentity,
    itemId: string,
    qty: number,
    store?: StoreSlug,
  ): Promise<CartEntity>;
  removeItem(
    identity: CartIdentity,
    itemId: string,
    store?: StoreSlug,
  ): Promise<CartEntity>;
  clearCart(identity: CartIdentity, store?: StoreSlug): Promise<CartEntity>;
  mergeCart(
    userId: string,
    guestId: string | null,
    items?: AddCartItemInput[],
    store?: StoreSlug,
  ): Promise<CartEntity>;
}
