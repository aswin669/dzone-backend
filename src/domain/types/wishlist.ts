import type { StoreSlug } from './catalog';

export interface WishlistProductItem {
  wishlistItemId: string;
  addedAt: Date;
  id: string;
  store: StoreSlug | null;
  name: string;
  slug: string;
  price: number;
  oldPrice: number | null;
  discount: number | null;
  image: string;
  stock: number;
  sizes: string[];
  colors: string[];
  tag: string | null;
}

export interface WishlistToggleResult {
  wishlisted: boolean;
  productId: string;
}
