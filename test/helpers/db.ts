import { prisma } from '../../src/infrastructure/prisma';

export async function resetDatabase(): Promise<void> {
  await prisma.affiliateCommission.deleteMany();
  await prisma.affiliatePayout.deleteMany();
  await prisma.affiliateClick.deleteMany();
  await prisma.influencerSocialProfile.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.refund.deleteMany();
  await prisma.inventoryMovement.deleteMany();
  await prisma.orderStatusEvent.deleteMany();
  await prisma.couponRedemption.deleteMany();
  await prisma.refreshToken.deleteMany();
  await prisma.adminNotification.deleteMany();
  await prisma.adminLoginHistory.deleteMany();
  await prisma.adminAuditLog.deleteMany();
  await prisma.visitorEvent.deleteMany();
  await prisma.cartItem.deleteMany();
  await prisma.cart.deleteMany();
  await prisma.contactInquiry.deleteMany();
  await prisma.wishlistItem.deleteMany();
  await prisma.review.deleteMany();
  await prisma.storeSettings.deleteMany();
  await prisma.adminUser.deleteMany();
  await prisma.adminRole.deleteMany();
  await prisma.limitedDeal.deleteMany();
  await prisma.flashSale.deleteMany();
  await prisma.banner.deleteMany();
  await prisma.coupon.deleteMany();
  await prisma.influencer.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.productVariant.deleteMany();
  await prisma.product.deleteMany();
  await prisma.address.deleteMany();
  await prisma.category.deleteMany();
  await prisma.user.deleteMany();
}
