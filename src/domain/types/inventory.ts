import type { StoreSlug } from './catalog';

export type InventoryReason =
  | 'ORDER'
  | 'ORDER_CANCEL'
  | 'ADMIN_ADJUST'
  | 'REFUND_RESTOCK'
  | 'IMPORT';

export interface InventoryMovementEntity {
  id: string;
  productId: string;
  productName?: string;
  variantId: string | null;
  delta: number;
  balanceAfter: number;
  reason: InventoryReason;
  store: StoreSlug | null;
  orderId: string | null;
  orderNumber?: string | null;
  adminUserId: string | null;
  adminName?: string | null;
  note: string | null;
  createdAt: Date;
}

/** One unit of stock to move: a product, optionally narrowed to a variant. */
export interface StockLine {
  productId: string;
  variantId: string | null;
  qty: number;
}

/** Why a stock change happened and who/what caused it. Written to the ledger. */
export interface MovementContext {
  reason: InventoryReason;
  store?: StoreSlug | null;
  orderId?: string | null;
  adminUserId?: string | null;
  note?: string | null;
}

export type StockLevelFilter = 'all' | 'low' | 'out';

export interface StockVariantRow {
  id: string;
  sku: string | null;
  size: string | null;
  color: string | null;
  stock: number;
}

/** One product as the inventory page shows it: one shared stock figure. */
export interface StockRow {
  productId: string;
  name: string;
  sku: string;
  image: string;
  status: string;
  stores: StoreSlug[];
  stock: number;
  variants: StockVariantRow[];
  /** Product or any variant at or below the threshold. */
  low: boolean;
  /** Product or any variant at zero. */
  out: boolean;
}

export interface StockListFilter {
  store?: StoreSlug;
  search?: string;
  level: StockLevelFilter;
  threshold: number;
  page: number;
  limit: number;
}

export interface StockMismatch {
  productId: string;
  name: string;
  sku: string;
  stores: StoreSlug[];
  productStock: number;
  variantTotal: number;
  variantCount: number;
}

export interface StockAdjustmentResult {
  productId: string;
  variantId: string | null;
  /** New stock of the adjusted line (the variant, or the product). */
  stock: number;
  /** New product total. */
  productStock: number;
}
