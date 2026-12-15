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
