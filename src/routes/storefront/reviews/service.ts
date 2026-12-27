import type { IAuditAndOperationsRepository } from '../../../domain/repositories/IAuditRepository';
import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type { IReviewRepository } from '../../../domain/repositories/IReviewRepository';
import type {
  AdminReviewListInput,
  CreateReviewInput,
  IReviewService,
  ModerateReviewInput,
} from '../../../domain/services/IReviewService';
import type { PaginatedResult, StoreSlug } from '../../../domain/types/catalog';
import type { ReviewEntity } from '../../../domain/types/review';
import { ConflictError, ForbiddenError, NotFoundError } from '../../../utils/errors';
import { runTransaction } from '../../../utils/transaction';

export class ReviewService implements IReviewService {
  constructor(
    private readonly reviewRepo: IReviewRepository,
    private readonly productRepo: IProductRepository,
    private readonly auditRepo?: IAuditAndOperationsRepository,
  ) {}

  async getProductReviews(productId: string): Promise<ReviewEntity[]> {
    return this.reviewRepo.findApprovedByProduct(productId);
  }

  async getFeaturedReviews(
    limit = 6,
    store?: StoreSlug,
  ): Promise<ReviewEntity[]> {
    return this.reviewRepo.findFeatured(limit, store);
  }

  async createReview(input: CreateReviewInput): Promise<ReviewEntity> {
    const product = await this.productRepo.findById(input.productId);
    if (!product) {
      throw new NotFoundError('Product not found');
    }
    if (!(await this.reviewRepo.hasReceived(input.userId, input.productId))) {
      throw new ForbiddenError(
        'You can review this product after an order with it has been delivered to you.',
      );
    }
    if (await this.reviewRepo.existsByUser(input.userId, input.productId)) {
      throw new ConflictError('You have already reviewed this product.');
    }

    const created = await this.reviewRepo.create({
      productId: input.productId,
      userId: input.userId,
      authorName:
        input.userName?.trim() ||
        input.authorName?.trim() ||
        'Customer',
      rating: Math.round(input.rating),
      title: input.title ?? null,
      comment: input.comment.trim(),
    });

    await this.auditRepo
      ?.createNotification({
        store: product.store,
        type: 'REVIEW',
        title: `New ${created.rating}★ Review Pending`,
        message: `${created.authorName} reviewed "${product.name}"`,
        link: '/admin/reviews',
      })
      .catch(() => {});

    return created;
  }

  async listAdminReviews(
    input: AdminReviewListInput,
  ): Promise<PaginatedResult<ReviewEntity>> {
    return this.reviewRepo.findAdminMany({
      store: input.store,
      status: input.status,
      productId: input.productId,
      page: input.page ?? 1,
      limit: input.limit ?? 20,
    });
  }

  async moderateReview(
    id: string,
    input: ModerateReviewInput,
  ): Promise<ReviewEntity> {
    const existing = await this.reviewRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Review not found');
    }

    return runTransaction(async (tx) => {
      const updated = await this.reviewRepo.update(id, input, tx);
      await this.reviewRepo.syncProductRating(updated.productId, tx);
      return updated;
    });
  }

  async deleteReview(id: string): Promise<void> {
    const existing = await this.reviewRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Review not found');
    }

    await runTransaction(async (tx) => {
      await this.reviewRepo.delete(id, tx);
      await this.reviewRepo.syncProductRating(existing.productId, tx);
    });
  }
}
