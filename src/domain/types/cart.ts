import type { StoreSlug } from './catalog';

export interface CartIdentity {
  userId: string | null;
  guestId: string | null;
}

export interface CartItemProductSummary {
  id: string;
  store: StoreSlug | null;
  stores: StoreSlug[];
  name: string;
  slug: string;
  image: string;
  price: number;
  oldPrice: number | null;
  discount: number | null;
  status: string;
}

export interface CartItemEntity {
  id: string;
  cartId: string;
  productId: string;
  size: string | null;
  color: string | null;
  qty: number;
  /** Storefront the item was added from; null for older items. */
  originStore: StoreSlug | null;
  unitPrice: number;
  lineTotal: number;
  availableStock: number;
  inStock: boolean;
  product: CartItemProductSummary;
  createdAt: Date;
  updatedAt: Date;
}

export interface CartEntity {
  id: string | null;
  userId: string | null;
  guestId: string | null;
  items: CartItemEntity[];
  itemCount: number;
  subtotal: number;
  storeSubtotals: {
    'd-zone': number;
    'dream-moto': number;
    'dream-decore': number;
  };
}
