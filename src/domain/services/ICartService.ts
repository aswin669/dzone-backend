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
  ): Promise<CartEntity>;
  removeItem(identity: CartIdentity, itemId: string): Promise<CartEntity>;
  clearCart(identity: CartIdentity): Promise<CartEntity>;
  mergeCart(
    userId: string,
    guestId: string | null,
    items?: AddCartItemInput[],
  ): Promise<CartEntity>;
}
