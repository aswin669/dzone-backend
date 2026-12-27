import type { ICartRepository } from '../../../domain/repositories/ICartRepository';
import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type {
  AddCartItemInput,
  ICartService,
} from '../../../domain/services/ICartService';
import type { CartEntity, CartIdentity } from '../../../domain/types/cart';
import type { ProductEntity, StoreSlug } from '../../../domain/types/catalog';
import { BadRequestError, NotFoundError } from '../../../utils/errors';
import { fromPrismaStore } from '../../../utils/store';
import {
  type PrismaTransactionClient,
  runTransaction,
} from '../../../utils/transaction';

function assertIdentity(identity: CartIdentity): void {
  if (!identity.userId && !identity.guestId) {
    throw new BadRequestError(
      'Authentication or x-cart-id header is required',
    );
  }
}

function notEnoughStock(name: string, available: number): string {
  return available <= 0 ? `"${name}" is out of stock` : `Only ${available} left of "${name}"`;
}

function resolveAvailableStock(
  product: ProductEntity,
  size: string | null,
  color: string | null,
): number {
  if (product.status !== 'Active') {
    throw new BadRequestError(`Product "${product.name}" is not available`);
  }

  const variants = product.variants ?? [];
  if (variants.length > 0 && (size !== null || color !== null)) {
    const matched = variants.find(
      (v) =>
        (size === null || v.size === size) &&
        (color === null || v.color === color),
    );
    if (!matched) {
      throw new BadRequestError(
        `Requested variant not found for "${product.name}"`,
      );
    }
    return matched.stock;
  }

  return product.stock;
}

export class CartService implements ICartService {
  constructor(
    private readonly cartRepo: ICartRepository,
    private readonly productRepo: IProductRepository,
  ) {}

  async getCart(
    identity: CartIdentity,
    store?: StoreSlug,
  ): Promise<CartEntity> {
    assertIdentity(identity);
    return this.cartRepo.getHydratedCart(identity, store);
  }

  async addItem(
    identity: CartIdentity,
    input: AddCartItemInput,
  ): Promise<CartEntity> {
    assertIdentity(identity);
    const size = input.size ?? null;
    const color = input.color ?? null;

    await runTransaction(async (tx) => {
      const product = await this.productRepo.findById(input.productId, tx);
      if (!product) {
        throw new NotFoundError('Product not found');
      }
      if (
        input.store &&
        !(await this.productRepo.isPurchasableInStore(
          input.productId,
          input.store,
          tx,
        ))
      ) {
        throw new BadRequestError(
          `"${product.name}" is not available on this storefront`,
        );
      }

      const available = resolveAvailableStock(product, size, color);
      const cartId = await this.cartRepo.findOrCreateCartId(identity, tx);
      const existing = await this.cartRepo.findItemByKey(
        cartId,
        input.productId,
        size,
        color,
        input.store,
        tx,
      );

      const targetQty = (existing?.qty ?? 0) + input.qty;
      if (targetQty > available) {
        throw new BadRequestError(
          notEnoughStock(product.name, available),
        );
      }

      if (existing) {
        await this.cartRepo.updateItemQty(existing.id, targetQty, tx, input.store);
      } else {
        await this.cartRepo.createItem(
          {
            cartId,
            productId: input.productId,
            size,
            color,
            qty: input.qty,
            originStore: input.store ?? null,
          },
          tx,
        );
      }
    });

    return this.cartRepo.getHydratedCart(identity, input.store);
  }

  async updateItemQty(
    identity: CartIdentity,
    itemId: string,
    qty: number,
    store?: StoreSlug,
  ): Promise<CartEntity> {
    assertIdentity(identity);

    await runTransaction(async (tx) => {
      const cartId = await this.cartRepo.findCartId(identity, tx);
      if (!cartId) {
        throw new NotFoundError('Cart item not found');
      }

      const existing = await this.cartRepo.findItemById(itemId, cartId, tx);
      if (!existing) {
        throw new NotFoundError('Cart item not found');
      }

      if (qty <= 0) {
        await this.cartRepo.deleteItem(existing.id, tx);
        return;
      }

      const product = await this.productRepo.findById(existing.productId, tx);
      if (!product) {
        throw new NotFoundError('Product not found');
      }

      const available = resolveAvailableStock(
        product,
        existing.size,
        existing.color,
      );
      if (qty > available) {
        throw new BadRequestError(
          notEnoughStock(product.name, available),
        );
      }

      await this.cartRepo.updateItemQty(existing.id, qty, tx);
    });

    return this.cartRepo.getHydratedCart(identity, store);
  }

  async removeItem(
    identity: CartIdentity,
    itemId: string,
    store?: StoreSlug,
  ): Promise<CartEntity> {
    assertIdentity(identity);

    await runTransaction(async (tx) => {
      const cartId = await this.cartRepo.findCartId(identity, tx);
      if (!cartId) {
        throw new NotFoundError('Cart item not found');
      }

      const existing = await this.cartRepo.findItemById(itemId, cartId, tx);
      if (!existing) {
        throw new NotFoundError('Cart item not found');
      }

      await this.cartRepo.deleteItem(existing.id, tx);
    });

    return this.cartRepo.getHydratedCart(identity, store);
  }

  async clearCart(
    identity: CartIdentity,
    store?: StoreSlug,
  ): Promise<CartEntity> {
    assertIdentity(identity);

    await runTransaction(async (tx) => {
      const cartId = await this.cartRepo.findCartId(identity, tx);
      if (cartId) {
        await this.cartRepo.clearCart(cartId, store, tx);
      }
    });

    return this.cartRepo.getHydratedCart(identity, store);
  }

  async mergeCart(
    userId: string,
    guestId: string | null,
    items: AddCartItemInput[] = [],
    store?: StoreSlug,
  ): Promise<CartEntity> {
    const userIdentity: CartIdentity = { userId, guestId: null };

    await runTransaction(async (tx) => {
      const userCartId = await this.cartRepo.findOrCreateCartId(
        userIdentity,
        tx,
      );

      const toMerge: AddCartItemInput[] = [...items];

      if (guestId) {
        const guestCartId = await this.cartRepo.findCartId(
          { userId: null, guestId },
          tx,
        );
        if (guestCartId) {
          const guestItems = await this.cartRepo.listRawItems(guestCartId, tx);
          for (const gi of guestItems) {
            toMerge.push({
              productId: gi.productId,
              size: gi.size,
              color: gi.color,
              qty: gi.qty,
              // Stays in the cart of the storefront it was added on.
              store: gi.originStore
                ? fromPrismaStore(gi.originStore)
                : undefined,
            });
          }
          await this.cartRepo.deleteCart(guestCartId, tx);
        }
      }

      await this.mergeItemsIntoCart(userCartId, toMerge, tx);
    });

    return this.cartRepo.getHydratedCart(userIdentity, store);
  }

  private async mergeItemsIntoCart(
    cartId: string,
    items: AddCartItemInput[],
    tx: PrismaTransactionClient,
  ): Promise<void> {
    for (const item of items) {
      const product = await this.productRepo.findById(item.productId, tx);
      if (!product || product.status !== 'Active') continue;
      if (
        item.store &&
        !(await this.productRepo.isPurchasableInStore(
          item.productId,
          item.store,
          tx,
        ))
      ) {
        continue;
      }

      const size = item.size ?? null;
      const color = item.color ?? null;

      let available = product.stock;
      const variants = product.variants ?? [];
      if (variants.length > 0 && (size !== null || color !== null)) {
        const matched = variants.find(
          (v) =>
            (size === null || v.size === size) &&
            (color === null || v.color === color),
        );
        if (!matched) continue;
        available = matched.stock;
      }

      if (available <= 0) continue;

      const existing = await this.cartRepo.findItemByKey(
        cartId,
        item.productId,
        size,
        color,
        item.store,
        tx,
      );
      const nextQty = Math.min((existing?.qty ?? 0) + item.qty, available);
      if (nextQty <= 0) continue;

      if (existing) {
        await this.cartRepo.updateItemQty(existing.id, nextQty, tx, item.store);
      } else {
        await this.cartRepo.createItem(
          {
            cartId,
            productId: item.productId,
            size,
            color,
            qty: nextQty,
            originStore: item.store ?? null,
          },
          tx,
        );
      }
    }
  }
}
