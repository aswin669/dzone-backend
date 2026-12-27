import type { IAffiliateRepository } from '../domain/repositories/IAffiliateRepository';
import {
  AffiliateService,
  affiliateConfigFromEnv,
} from '../routes/admin/affiliate/service';
import { AffiliateRepository } from './repositories/affiliate';
import type { IInfluencerApplicationRepository } from '../domain/repositories/IInfluencerApplicationRepository';
import { InfluencerApplicationRepository } from './repositories/influencerApplication';
import { InfluencerApplicationService } from '../routes/admin/influencerApplications/service';
import { EmailOutbox } from '../services/email/EmailOutbox';
import { TurnstileVerifier } from '../services/TurnstileVerifier';
import { ShiprocketClient, shiprocketConfigFromEnv } from '../services/ShiprocketClient';
import { ShipmentRepository } from './repositories/shipment';
import { ShippingService } from '../routes/admin/orders/shippingService';
import path from 'path';

import type { FastifyInstance } from 'fastify';

import type { IAddressRepository } from '../domain/repositories/IAddressRepository';
import type { IAdminCustomerRepository } from '../domain/repositories/IAdminCustomerRepository';
import type { IAdminRbacRepository } from '../domain/repositories/IAdminRbacRepository';
import type { IAnalyticsRepository } from '../domain/repositories/IAnalyticsRepository';
import type { IAuditAndOperationsRepository } from '../domain/repositories/IAuditRepository';
import type { ICartRepository } from '../domain/repositories/ICartRepository';
import type { IInventoryRepository } from '../domain/repositories/IInventoryRepository';
import type { IInventoryService } from '../domain/services/IInventoryService';
import type { ICategoryRepository } from '../domain/repositories/ICategoryRepository';
import type { IContactRepository } from '../domain/repositories/IContactRepository';
import type { ICouponRepository } from '../domain/repositories/ICouponRepository';
import type { IMarketingRepository } from '../domain/repositories/IMarketingRepository';
import type { IOrderRepository } from '../domain/repositories/IOrderRepository';
import type { IPaymentRepository } from '../domain/repositories/IPaymentRepository';
import type { IRefundRepository } from '../domain/repositories/IRefundRepository';
import type { IProductRepository } from '../domain/repositories/IProductRepository';
import type { IRefreshTokenRepository } from '../domain/repositories/IRefreshTokenRepository';
import type { IReviewRepository } from '../domain/repositories/IReviewRepository';
import type { IStoreSettingsRepository } from '../domain/repositories/IStoreSettingsRepository';
import type { IUserRepository } from '../domain/repositories/IUserRepository';
import type { IVisitorAnalyticsRepository } from '../domain/repositories/IVisitorAnalyticsRepository';
import type { IWishlistRepository } from '../domain/repositories/IWishlistRepository';
import type { IAccountService } from '../domain/services/IAccountService';
import type { IAdminCategoryService } from '../domain/services/IAdminCategoryService';
import type { IAdminCustomerService } from '../domain/services/IAdminCustomerService';
import type { IAdminProductService } from '../domain/services/IAdminProductService';
import type { IAdminRbacService } from '../domain/services/IAdminRbacService';
import type { ICartService } from '../domain/services/ICartService';
import type { ICouponService } from '../domain/services/ICouponService';
import type { ICustomerAuthService } from '../domain/services/ICustomerAuthService';
import type { IEmailService } from '../domain/services/IEmailService';
import type {
  IAnalyticsService,
  IContactService,
} from '../domain/services/IExtrasService';
import type { IMarketingService } from '../domain/services/IMarketingService';
import type { IMediaStorageService } from '../domain/services/IMediaStorageService';
import type { IOrderService } from '../domain/services/IOrderService';
import type { IPaymentGateway } from '../domain/services/IPaymentGateway';
import type { IReviewService } from '../domain/services/IReviewService';
import type { IStorefrontCategoryService } from '../domain/services/IStorefrontCategoryService';
import type { IStorefrontHomeService } from '../domain/services/IStorefrontHomeService';
import type { IStorefrontProductService } from '../domain/services/IStorefrontProductService';
import type { IStoreSettingsService } from '../domain/services/IStoreSettingsService';
import type { IWishlistService } from '../domain/services/IWishlistService';
import { AdminCategoryService } from '../routes/admin/categories/service';
import { AdminCustomerService } from '../routes/admin/customers/service';
import { AnalyticsService } from '../routes/admin/analytics/service';
import { AdminProductService } from '../routes/admin/products/service';
import { AdminRbacService } from '../routes/admin/rbac/service';
import { RefundService } from '../routes/admin/orders/refundService';
import { StoreSettingsService } from '../routes/admin/settings/service';
import { AccountService } from '../routes/storefront/account/service';
import { CustomerAuthService } from '../routes/storefront/auth/service';
import { StorefrontCategoryService } from '../routes/storefront/categories/service';
import { InventoryService } from '../routes/admin/inventory/service';
import { CartService } from '../routes/storefront/cart/service';
import { ContactService } from '../routes/storefront/contact/service';
import { CouponService } from '../routes/storefront/coupons/service';
import { MarketingService } from '../routes/storefront/marketing/service';
import { OrderService } from '../routes/storefront/orders/service';
import { PaymentService } from '../routes/storefront/payments/service';
import { StorefrontHomeService } from '../routes/storefront/home/service';
import { StorefrontProductService } from '../routes/storefront/products/service';
import { ReviewService } from '../routes/storefront/reviews/service';
import { WishlistService } from '../routes/storefront/wishlist/service';
import { CloudinaryMediaStorageService } from '../services/CloudinaryMediaStorageService';
import { LocalMediaStorageService } from '../services/LocalMediaStorageService';
import { RazorpayGateway, razorpayConfigFromEnv } from '../services/RazorpayGateway';
import { BrevoEmailService } from '../services/BrevoEmailService';
import { SmtpEmailService } from '../services/SmtpEmailService';
import { AddressRepository } from './repositories/address';
import { AdminCustomerRepository } from './repositories/adminCustomer';
import { AdminRbacRepository } from './repositories/adminRbac';
import { AnalyticsRepository } from './repositories/analytics';
import { CartRepository } from './repositories/cart';
import { InventoryRepository } from './repositories/inventory';
import { CategoryRepository } from './repositories/category';
import { ContactRepository } from './repositories/contact';
import { CouponRepository } from './repositories/coupon';
import { MarketingRepository } from './repositories/marketing';
import { OrderRepository } from './repositories/order';
import { PaymentRepository } from './repositories/payment';
import { ProductRepository } from './repositories/product';
import { RefundRepository } from './repositories/refund';
import { RefreshTokenRepository } from './repositories/refreshToken';
import { ReviewRepository } from './repositories/review';
import { StoreSettingsRepository } from './repositories/storeSettings';
import { UserRepository } from './repositories/user';
import { VisitorAnalyticsRepository } from './repositories/visitorAnalytics';
import { WishlistRepository } from './repositories/wishlist';
import { OrderMailer } from '../services/email/OrderMailer';
import { ReturnService } from '../routes/storefront/orders/returnService';
import { AuditAndOperationsRepository } from './repositories/audit';

export interface DiContainer {
  categoryRepo: ICategoryRepository;
  productRepo: IProductRepository;
  userRepo: IUserRepository;
  orderRepo: IOrderRepository;
  marketingRepo: IMarketingRepository;
  couponRepo: ICouponRepository;
  adminRbacRepo: IAdminRbacRepository;
  refreshTokenRepo: IRefreshTokenRepository;
  adminCustomerRepo: IAdminCustomerRepository;
  storeSettingsRepo: IStoreSettingsRepository;
  addressRepo: IAddressRepository;
  reviewRepo: IReviewRepository;
  wishlistRepo: IWishlistRepository;
  analyticsRepo: IAnalyticsRepository;
  visitorRepo: IVisitorAnalyticsRepository;
  auditRepo: IAuditAndOperationsRepository;
  contactRepo: IContactRepository;
  cartRepo: ICartRepository;
  mediaStorageService: IMediaStorageService;
  emailService: IEmailService;
  adminRbacService: IAdminRbacService;
  adminCustomerService: IAdminCustomerService;
  customerAuthService: ICustomerAuthService;
  accountService: IAccountService;
  adminCategoryService: IAdminCategoryService;
  adminProductService: IAdminProductService;
  storefrontCategoryService: IStorefrontCategoryService;
  storefrontProductService: IStorefrontProductService;
  storefrontHomeService: IStorefrontHomeService;
  orderService: IOrderService;
  marketingService: IMarketingService;
  couponService: ICouponService;
  storeSettingsService: IStoreSettingsService;
  reviewService: IReviewService;
  wishlistService: IWishlistService;
  analyticsService: IAnalyticsService;
  contactService: IContactService;
  cartService: ICartService;
  inventoryRepo: IInventoryRepository;
  inventoryService: IInventoryService;
  refundRepo: IRefundRepository;
  paymentRepo: IPaymentRepository;
  paymentGateway: IPaymentGateway;
  refundService: RefundService;
  paymentService: PaymentService;
  affiliateRepo: IAffiliateRepository;
  affiliateService: AffiliateService;
  emailOutbox: EmailOutbox;
  influencerApplicationRepo: IInfluencerApplicationRepository;
  influencerApplicationService: InfluencerApplicationService;
  shippingProvider: ShiprocketClient;
  shipmentRepo: ShipmentRepository;
  shippingService: ShippingService;
  returnService: ReturnService;
}

declare module 'fastify' {
  interface FastifyInstance {
    di: DiContainer;
  }
}

export function registerDi(fastify: FastifyInstance): void {
  const categoryRepo = new CategoryRepository();
  const productRepo = new ProductRepository();
  const userRepo = new UserRepository();
  const orderRepo = new OrderRepository();
  const marketingRepo = new MarketingRepository();
  const couponRepo = new CouponRepository();
  const adminRbacRepo = new AdminRbacRepository();
  const refreshTokenRepo = new RefreshTokenRepository();
  const adminCustomerRepo = new AdminCustomerRepository();
  const storeSettingsRepo = new StoreSettingsRepository();
  const addressRepo = new AddressRepository();
  const reviewRepo = new ReviewRepository();
  const wishlistRepo = new WishlistRepository();
  const analyticsRepo = new AnalyticsRepository();
  const visitorRepo = new VisitorAnalyticsRepository();
  const auditRepo = new AuditAndOperationsRepository();
  const contactRepo = new ContactRepository();
  const cartRepo = new CartRepository();
  const inventoryRepo = new InventoryRepository();
  const refundRepo = new RefundRepository();
  const paymentRepo = new PaymentRepository();
  const affiliateRepo = new AffiliateRepository();
  const paymentGateway: IPaymentGateway = new RazorpayGateway(
    razorpayConfigFromEnv(process.env),
  );

  const useCloudinary =
    process.env.NODE_ENV !== 'test' &&
    Boolean(process.env.CLOUDINARY_CLOUD_NAME) &&
    Boolean(process.env.CLOUDINARY_API_KEY) &&
    Boolean(process.env.CLOUDINARY_API_SECRET);

  const uploadDir = path.resolve(
    process.cwd(),
    process.env.UPLOAD_DIR ?? 'uploads',
  );
  const publicBaseUrl = process.env.PUBLIC_BASE_URL ?? 'http://localhost:4000';

  const mediaStorageService: IMediaStorageService = useCloudinary
    ? new CloudinaryMediaStorageService(
        process.env.CLOUDINARY_CLOUD_NAME!,
        process.env.CLOUDINARY_API_KEY!,
        process.env.CLOUDINARY_API_SECRET!,
      )
    : new LocalMediaStorageService(uploadDir, publicBaseUrl);

  // BREVO_API_KEY wins over SMTP_*: it also works where the SMTP ports are blocked.
  const mailFrom = process.env.SMTP_FROM || process.env.SMTP_USER;
  const emailService: IEmailService =
    process.env.NODE_ENV !== 'test' && process.env.BREVO_API_KEY && mailFrom
      ? new BrevoEmailService({ apiKey: process.env.BREVO_API_KEY, from: mailFrom })
      : new SmtpEmailService(
    process.env.NODE_ENV !== 'test' &&
      process.env.SMTP_HOST &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS
      ? {
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT ?? 587),
          secure: process.env.SMTP_SECURE === 'true',
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
          from: process.env.SMTP_FROM ?? process.env.SMTP_USER,
        }
      : null,
  );

  const emailOutbox = new EmailOutbox(emailService);
  const affiliateConfig = affiliateConfigFromEnv(process.env);
  const affiliateService = new AffiliateService(affiliateRepo, affiliateConfig, auditRepo, emailOutbox);
  const influencerApplicationRepo = new InfluencerApplicationRepository();
  const influencerApplicationService = new InfluencerApplicationService({
    repo: influencerApplicationRepo,
    affiliateRepo,
    settingsRepo: storeSettingsRepo,
    media: mediaStorageService,
    outbox: emailOutbox,
    captcha: new TurnstileVerifier(
      process.env.NODE_ENV === 'test' ? null : process.env.TURNSTILE_SECRET_KEY || null,
    ),
    auditRepo,
    siteUrl: process.env.PARTNER_SITE_URL || process.env.FRONTEND_URL || 'http://localhost:3000',
    ipSalt: affiliateConfig.ipSalt,
  });

  const adminRbacService = new AdminRbacService(
    adminRbacRepo,
    (payload) => fastify.jwt.sign(payload, { expiresIn: '1d' }),
    refreshTokenRepo,
    auditRepo,
  );
  const siteUrl = (process.env.FRONTEND_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
  const orderMailer = new OrderMailer(emailOutbox, orderRepo, siteUrl);
  const customerAuthService = new CustomerAuthService(
    userRepo,
    refreshTokenRepo,
    (payload) => fastify.jwt.sign(payload, { expiresIn: '1d' }),
    emailService,
    siteUrl,
    emailOutbox,
  );
  const accountService = new AccountService(userRepo, addressRepo);
  const adminCategoryService = new AdminCategoryService(categoryRepo);
  const adminCustomerService = new AdminCustomerService(adminCustomerRepo);
  const inventoryService = new InventoryService(inventoryRepo);
  const adminProductService = new AdminProductService(
    productRepo,
    categoryRepo,
    inventoryService,
  );
  const storefrontCategoryService = new StorefrontCategoryService(categoryRepo);
  const storefrontProductService = new StorefrontProductService(productRepo, marketingRepo);
  const storefrontHomeService = new StorefrontHomeService(productRepo, categoryRepo, marketingRepo);
  const shippingProvider = new ShiprocketClient(
    process.env.NODE_ENV === 'test' && !process.env.SHIPROCKET_EMAIL ? null : shiprocketConfigFromEnv(process.env),
  );
  const shipmentRepo = new ShipmentRepository();
  const shippingService: ShippingService = new ShippingService({
    shipments: shipmentRepo,
    provider: shippingProvider,
    orderRepo,
    productRepo,
    settingsRepo: storeSettingsRepo,
    // OrderService is created next and also uses this service.
    orders: {
      advanceFromCarrier: (id, input, tx): ReturnType<IOrderService['advanceFromCarrier']> =>
        orderService.advanceFromCarrier(id, input, tx),
    },
    auditRepo,
  });
  const orderService = new OrderService({
    marketingRepo,
    orderRepo,
    productRepo,
    couponRepo,
    storeSettingsRepo,
    inventoryService,
    refundRepo,
    cartRepo,
    auditRepo,
    affiliate: affiliateService,
    shipping: shippingService,
    mailer: orderMailer,
    onlinePaymentsEnabled: () => process.env.NODE_ENV === 'test' || paymentGateway.isConfigured(),
    paymentRepo,
    paymentWindowMinutes: Number(process.env.PAYMENT_WINDOW_MINUTES ?? 60),
  });
  const refundService = new RefundService({
    orderRepo,
    refundRepo,
    paymentRepo,
    productRepo,
    inventoryService,
    gateway: paymentGateway,
    auditRepo,
    affiliate: affiliateService,
    mailer: orderMailer,
  });
  const returnService = new ReturnService({
    orderRepo,
    auditRepo,
    mailer: orderMailer,
    windowDays: Number(process.env.RETURN_WINDOW_DAYS ?? 7),
  });
  const paymentService = new PaymentService({
    orderRepo,
    paymentRepo,
    refundRepo,
    gateway: paymentGateway,
    auditRepo,
    orders: orderService,
    mailer: orderMailer,
    paymentWindowMinutes: Number(process.env.PAYMENT_WINDOW_MINUTES ?? 60),
  });
  const marketingService = new MarketingService(marketingRepo, productRepo);
  const couponService = new CouponService(couponRepo);
  const storeSettingsService = new StoreSettingsService(storeSettingsRepo);
  const reviewService = new ReviewService(reviewRepo, productRepo, auditRepo);
  const wishlistService = new WishlistService(wishlistRepo, productRepo, marketingRepo);
  const analyticsService = new AnalyticsService(analyticsRepo, visitorRepo);
  const contactService = new ContactService(contactRepo, auditRepo);
  const cartService = new CartService(cartRepo, productRepo);

  fastify.decorate('di', {
    categoryRepo,
    productRepo,
    userRepo,
    orderRepo,
    marketingRepo,
    couponRepo,
    adminRbacRepo,
    refreshTokenRepo,
    adminCustomerRepo,
    storeSettingsRepo,
    addressRepo,
    reviewRepo,
    wishlistRepo,
    analyticsRepo,
    visitorRepo,
    auditRepo,
    contactRepo,
    cartRepo,
    mediaStorageService,
    emailService,
    adminRbacService,
    adminCustomerService,
    customerAuthService,
    accountService,
    adminCategoryService,
    adminProductService,
    storefrontCategoryService,
    storefrontProductService,
    storefrontHomeService,
    orderService,
    marketingService,
    couponService,
    storeSettingsService,
    reviewService,
    wishlistService,
    analyticsService,
    contactService,
    cartService,
    inventoryRepo,
    inventoryService,
    refundRepo,
    paymentRepo,
    paymentGateway,
    refundService,
    paymentService,
    affiliateRepo,
    affiliateService,
    emailOutbox,
    influencerApplicationRepo,
    influencerApplicationService,
    shippingProvider,
    shipmentRepo,
    shippingService,
    returnService,
  });
}
