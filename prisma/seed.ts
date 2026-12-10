import {
  AdminStatus,
  CategoryStatus,
  CouponType,
  CustomerStatus,
  PrismaClient,
  ProductStatus,
  ReviewStatus,
  StoreType,
  UserRole,
} from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  // 1. Admin Roles & Operators
  const superAdminRole = await prisma.adminRole.upsert({
    where: { name: 'Super Admin' },
    update: { permissions: ['all'] },
    create: {
      name: 'Super Admin',
      description: 'Full access to all D-Zone admin features',
      permissions: ['all'],
    },
  });

  const storeManagerRole = await prisma.adminRole.upsert({
    where: { name: 'Store Manager' },
    update: {
      permissions: [
        'catalog',
        'orders',
        'marketing',
        'customers',
        'reviews_moderate',
      ],
    },
    create: {
      name: 'Store Manager',
      description: 'Manages catalog, orders, marketing, customers, and reviews',
      permissions: [
        'catalog',
        'orders',
        'marketing',
        'customers',
        'reviews_moderate',
      ],
    },
  });

  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'admin@dzone.local';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin@123456';
  const adminHash = await bcrypt.hash(adminPassword, 10);

  await prisma.adminUser.upsert({
    where: { email: adminEmail },
    update: { roleId: superAdminRole.id, status: AdminStatus.ACTIVE },
    create: {
      name: 'D-Zone Super Admin',
      email: adminEmail,
      passwordHash: adminHash,
      roleId: superAdminRole.id,
      status: AdminStatus.ACTIVE,
    },
  });

  const managerHash = await bcrypt.hash('Manager@123456', 10);
  await prisma.adminUser.upsert({
    where: { email: 'manager@dzone.local' },
    update: { roleId: storeManagerRole.id, status: AdminStatus.ACTIVE },
    create: {
      name: 'Store Manager',
      email: 'manager@dzone.local',
      passwordHash: managerHash,
      roleId: storeManagerRole.id,
      status: AdminStatus.ACTIVE,
    },
  });

  // 2. Store Settings
  await prisma.storeSettings.upsert({
    where: { store: StoreType.dream_moto },
    update: {},
    create: {
      store: StoreType.dream_moto,
      storeName: 'DREAM MOTO',
      tagline: 'Ride Beyond Limits',
      supportEmail: 'support@dreammoto.in',
      supportPhone: '+91 98765 43210',
      currency: 'INR',
      currencySymbol: '₹',
      freeShippingThreshold: 999,
      standardShippingFee: 99,
      expressShippingFee: 199,
      taxPercentage: 18,
      gstin: '29AABCD1234E1Z5',
      address: '100 Feet Road, Indiranagar, Bengaluru, Karnataka 560038',
      gateways: { razorpay: true, upi: true, cod: true, stripe: false },
      notifications: {
        orderEmail: true,
        orderSms: true,
        lowStockAlert: true,
        lowStockLimit: 5,
      },
      socialLinks: {
        instagram: 'https://instagram.com/dreammoto.in',
        youtube: 'https://youtube.com/@dreammoto',
      },
    },
  });

  await prisma.storeSettings.upsert({
    where: { store: StoreType.dream_decore },
    update: {},
    create: {
      store: StoreType.dream_decore,
      storeName: 'DREAMS DECORE',
      tagline: 'Elevate Your Living Space',
      supportEmail: 'support@dreamsdecore.in',
      supportPhone: '+91 98765 43211',
      currency: 'INR',
      currencySymbol: '₹',
      freeShippingThreshold: 2499,
      standardShippingFee: 199,
      expressShippingFee: 349,
      taxPercentage: 18,
      gstin: '29AABCD1234E1Z6',
      address: '12th Main Road, HAL 2nd Stage, Bengaluru, Karnataka 560008',
      gateways: { razorpay: true, upi: true, cod: true, stripe: false },
      notifications: {
        orderEmail: true,
        orderSms: false,
        lowStockAlert: true,
        lowStockLimit: 5,
      },
      socialLinks: {
        instagram: 'https://instagram.com/dreamsdecore.in',
        pinterest: 'https://pinterest.com/dreamsdecore',
      },
    },
  });

  // 3. Categories
  const categoriesData = [
    {
      store: StoreType.dream_moto,
      name: 'Helmets',
      slug: 'helmets',
      icon: '◒',
      image:
        'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&w=900&q=80',
      description: 'ECE 22.06 & DOT certified full face, modular, and touring helmets.',
      subcategories: ['Full Face', 'Modular', 'Adventure'],
      sortOrder: 1,
    },
    {
      store: StoreType.dream_moto,
      name: 'Riding Jackets',
      slug: 'riding-jackets',
      icon: '◈',
      image:
        'https://images.unsplash.com/photo-1551028719-00167b16eac5?auto=format&fit=crop&w=900&q=80',
      description: 'CE Level 2 armored mesh and all-weather touring jackets.',
      subcategories: ['Mesh', 'All-Weather', 'Leather'],
      sortOrder: 2,
    },
    {
      store: StoreType.dream_moto,
      name: 'Riding Gloves',
      slug: 'riding-gloves',
      icon: '◇',
      image:
        'https://images.unsplash.com/photo-1547549082-6bc09f2049ae?auto=format&fit=crop&w=900&q=80',
      description: 'Kevlar knuckle-protected touring and track gloves.',
      subcategories: ['Touring', 'Racing', 'Urban'],
      sortOrder: 3,
    },
    {
      store: StoreType.dream_decore,
      name: 'Architectural Lighting',
      slug: 'lighting',
      icon: '◉',
      image:
        'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=900&q=80',
      description: 'Warm minimalist floor lamps, pendants, and wall sconces.',
      subcategories: ['Floor Lamps', 'Pendant Lights', 'Wall Sconces'],
      sortOrder: 1,
    },
    {
      store: StoreType.dream_decore,
      name: 'Accent Furniture',
      slug: 'furniture',
      icon: '▣',
      image:
        'https://images.unsplash.com/photo-1586023492125-27b2c045efd7?auto=format&fit=crop&w=900&q=80',
      description: 'Sculptural coffee tables, lounge chairs, and consoles.',
      subcategories: ['Coffee Tables', 'Lounge Chairs', 'Consoles'],
      sortOrder: 2,
    },
    {
      store: StoreType.dream_decore,
      name: 'Ceramic & Planters',
      slug: 'ceramics',
      icon: '◎',
      image:
        'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=900&q=80',
      description: 'Handcrafted stoneware vases and indoor planters.',
      subcategories: ['Vases', 'Indoor Planters'],
      sortOrder: 3,
    },
  ];

  const categoryMap = new Map<string, string>();
  for (const cat of categoriesData) {
    const saved = await prisma.category.upsert({
      where: { slug: cat.slug },
      update: {
        store: cat.store,
        stores: [cat.store],
        name: cat.name,
        icon: cat.icon,
        image: cat.image,
        description: cat.description,
        subcategories: cat.subcategories,
        sortOrder: cat.sortOrder,
        status: CategoryStatus.Active,
      },
      create: {
        ...cat,
        stores: [cat.store],
        status: CategoryStatus.Active,
      },
    });
    categoryMap.set(`${cat.store}:${cat.slug}`, saved.id);
  }

  // 4. Products & Variants
  const productsData = [
    {
      store: StoreType.dream_moto,
      categoryKey: `${StoreType.dream_moto}:helmets`,
      subcategory: 'Full Face',
      name: 'Apex Carbon Pro Helmet',
      slug: 'apex-carbon-pro-helmet',
      sku: 'DM-HLM-001',
      price: 8999,
      oldPrice: 10999,
      discount: 18,
      isFeatured: true,
      isBestseller: true,
      tag: 'BEST SELLER',
      image:
        'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&w=900&q=80',
      gallery: [
        'https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=900&q=80',
      ],
      description:
        'Ultra-lightweight 3K carbon fiber shell with Pinlock-ready anti-fog visor and emergency cheek-pad release.',
      specs: {
        'Safety Standard': 'ECE 22.06 & DOT',
        Weight: '1320g ± 50g',
        Shell: '3K Carbon Fiber',
        Visor: 'Pinlock 70 MaxVision',
      },
      sizes: ['M', 'L', 'XL'],
      colors: ['Matte Carbon', 'Racing Red'],
      variants: [
        { size: 'M', color: 'Matte Carbon', sku: 'DM-HLM-001-M-CRB', stock: 12 },
        { size: 'L', color: 'Matte Carbon', sku: 'DM-HLM-001-L-CRB', stock: 8 },
        { size: 'XL', color: 'Racing Red', sku: 'DM-HLM-001-XL-RED', stock: 4 },
      ],
    },
    {
      store: StoreType.dream_moto,
      categoryKey: `${StoreType.dream_moto}:riding-jackets`,
      subcategory: 'Mesh',
      name: 'Monsoon AirFlow CE-2 Jacket',
      slug: 'monsoon-airflow-ce2-jacket',
      sku: 'DM-JKT-002',
      price: 6499,
      oldPrice: 7999,
      discount: 19,
      isFeatured: true,
      isBestseller: true,
      tag: 'RIDER PICK',
      image:
        'https://images.unsplash.com/photo-1551028719-00167b16eac5?auto=format&fit=crop&w=900&q=80',
      gallery: [],
      description:
        'High-abrasion 600D Cordura mesh touring jacket with removable waterproof liner and CE Level 2 shoulder, elbow, and back armor.',
      specs: {
        Armor: 'CE Level 2 (Shoulder, Elbow, Back)',
        Fabric: '600D Cordura + 3D Mesh',
        Liner: 'Removable Waterproof Membrane',
      },
      sizes: ['M', 'L', 'XL'],
      colors: ['Stealth Black', 'Hi-Viz Grey'],
      variants: [
        { size: 'M', color: 'Stealth Black', sku: 'DM-JKT-002-M-BLK', stock: 10 },
        { size: 'L', color: 'Stealth Black', sku: 'DM-JKT-002-L-BLK', stock: 7 },
        { size: 'XL', color: 'Hi-Viz Grey', sku: 'DM-JKT-002-XL-GRY', stock: 3 },
      ],
    },
    {
      store: StoreType.dream_moto,
      categoryKey: `${StoreType.dream_moto}:riding-gloves`,
      subcategory: 'Touring',
      name: 'TrackPro Kevlar Touring Gloves',
      slug: 'trackpro-kevlar-touring-gloves',
      sku: 'DM-GLV-003',
      price: 2299,
      oldPrice: 2799,
      discount: 18,
      isFeatured: false,
      isBestseller: false,
      tag: 'NEW ARRIVAL',
      image:
        'https://images.unsplash.com/photo-1547549082-6bc09f2049ae?auto=format&fit=crop&w=900&q=80',
      gallery: [],
      description:
        'Full-grain goatskin leather gloves with carbon knuckle guards and touchscreen-compatible fingertips.',
      specs: {
        Material: 'Full-Grain Goatskin + Kevlar',
        Protection: 'Carbon Knuckle + Palm Slider',
      },
      sizes: ['M', 'L'],
      colors: ['Black'],
      variants: [
        { size: 'M', color: 'Black', sku: 'DM-GLV-003-M-BLK', stock: 18 },
        { size: 'L', color: 'Black', sku: 'DM-GLV-003-L-BLK', stock: 14 },
      ],
    },
    {
      store: StoreType.dream_decore,
      categoryKey: `${StoreType.dream_decore}:lighting`,
      subcategory: 'Floor Lamps',
      name: 'Aurum Brass Arc Floor Lamp',
      slug: 'aurum-brass-arc-floor-lamp',
      sku: 'DD-LMP-001',
      price: 12499,
      oldPrice: 14999,
      discount: 17,
      isFeatured: true,
      isBestseller: true,
      tag: 'BEST SELLER',
      image:
        'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=900&q=80',
      gallery: [],
      description:
        'Brushed antique brass arc floor lamp anchored by a solid honed Carrara marble base.',
      specs: {
        Height: '195 cm',
        Base: 'Honed Carrara Marble',
        Bulb: 'E27 Warm LED Included (2700K)',
      },
      sizes: ['Standard'],
      colors: ['Brushed Brass', 'Matte Black'],
      variants: [
        { size: 'Standard', color: 'Brushed Brass', sku: 'DD-LMP-001-BRS', stock: 6 },
        { size: 'Standard', color: 'Matte Black', sku: 'DD-LMP-001-BLK', stock: 4 },
      ],
    },
    {
      store: StoreType.dream_decore,
      categoryKey: `${StoreType.dream_decore}:furniture`,
      subcategory: 'Coffee Tables',
      name: 'Travertine Fluted Coffee Table',
      slug: 'travertine-fluted-coffee-table',
      sku: 'DD-FRN-002',
      price: 24999,
      oldPrice: 28999,
      discount: 14,
      isFeatured: true,
      isBestseller: true,
      tag: 'DESIGNER PICK',
      image:
        'https://images.unsplash.com/photo-1586023492125-27b2c045efd7?auto=format&fit=crop&w=900&q=80',
      gallery: [],
      description:
        'Handcrafted travertine-finish tabletop resting on a fluted solid ash wood plinth.',
      specs: {
        Dimensions: '110cm x 60cm x 36cm',
        Material: 'Natural Travertine + Ash Wood',
      },
      sizes: ['110cm Width'],
      colors: ['Warm Sand', 'Walnut'],
      variants: [
        { size: '110cm Width', color: 'Warm Sand', sku: 'DD-FRN-002-SND', stock: 3 },
        { size: '110cm Width', color: 'Walnut', sku: 'DD-FRN-002-WLN', stock: 5 },
      ],
    },
    {
      store: StoreType.dream_decore,
      categoryKey: `${StoreType.dream_decore}:ceramics`,
      subcategory: 'Vases',
      name: 'Sculptural Matte Stoneware Vase',
      slug: 'sculptural-matte-stoneware-vase',
      sku: 'DD-CRM-003',
      price: 1899,
      oldPrice: 2499,
      discount: 24,
      isFeatured: false,
      isBestseller: false,
      tag: 'LIMITED EDITION',
      image:
        'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=900&q=80',
      gallery: [],
      description:
        'Wheel-thrown stoneware centerpiece vase finished in tactile chalk-matte glaze.',
      specs: {
        Height: '28 cm',
        Material: 'Kiln-Fired Stoneware',
      },
      sizes: ['28cm'],
      colors: ['Chalk White', 'Terracotta'],
      variants: [
        { size: '28cm', color: 'Chalk White', sku: 'DD-CRM-003-WHT', stock: 15 },
        { size: '28cm', color: 'Terracotta', sku: 'DD-CRM-003-TER', stock: 9 },
      ],
    },
  ];

  const productMap = new Map<string, string>();
  for (const p of productsData) {
    const categoryId = categoryMap.get(p.categoryKey)!;
    const totalStock = p.variants.reduce((sum, v) => sum + v.stock, 0);

    const existing = await prisma.product.findUnique({ where: { sku: p.sku } });
    if (!existing) {
      const created = await prisma.product.create({
        data: {
          store: p.store,
          stores: [p.store],
          categoryId,
          subcategory: p.subcategory,
          name: p.name,
          slug: p.slug,
          sku: p.sku,
          price: p.price,
          oldPrice: p.oldPrice,
          discount: p.discount,
          stock: totalStock,
          status: ProductStatus.Active,
          isFeatured: p.isFeatured,
          isBestseller: p.isBestseller,
          tag: p.tag,
          image: p.image,
          gallery: p.gallery,
          description: p.description,
          specs: p.specs,
          sizes: p.sizes,
          colors: p.colors,
          variants: {
            create: p.variants,
          },
        },
      });
      productMap.set(p.sku, created.id);
    } else {
      productMap.set(p.sku, existing.id);
    }
  }

  // 5. Banners, Flash Sales, Limited Deals & Coupons
  const now = new Date();
  const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  if ((await prisma.banner.count()) === 0) {
    await prisma.banner.createMany({
      data: [
        {
          store: StoreType.dream_moto,
          title: 'Apex Carbon Series — Now ECE 22.06 Certified',
          subtitle: 'Free express shipping on orders above ₹999',
          ctaText: 'Shop Helmets',
          ctaUrl: '/dream-moto-store?category=helmets',
          desktopImage:
            'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&w=1600&q=80',
          sortOrder: 1,
          isActive: true,
          schedule: 'Permanent',
        },
        {
          store: StoreType.dream_decore,
          title: 'The Warm Minimalist Collection',
          subtitle: 'Handcrafted brass lighting & natural travertine',
          ctaText: 'Explore Lighting',
          ctaUrl: '/dream-decore?category=lighting',
          desktopImage:
            'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=1600&q=80',
          sortOrder: 1,
          isActive: true,
          schedule: 'Permanent',
        },
      ],
    });
  }

  if ((await prisma.flashSale.count()) === 0) {
    await prisma.flashSale.create({
      data: {
        store: StoreType.dream_moto,
        name: 'Weekend Rider Flash Sale',
        discountPercent: 20,
        productIds: [
          productMap.get('DM-HLM-001')!,
          productMap.get('DM-JKT-002')!,
        ],
        startTime: new Date(now.getTime() - 60 * 60 * 1000),
        endTime: nextWeek,
        isActive: true,
      },
    });
  }

  if ((await prisma.limitedDeal.count()) === 0) {
    await prisma.limitedDeal.create({
      data: {
        store: StoreType.dream_decore,
        productId: productMap.get('DD-LMP-001')!,
        dealPrice: 10999,
        originalPrice: 14999,
        endTime: nextWeek,
        isActive: true,
        stockClaimed: 35,
      },
    });
  }

  await prisma.coupon.upsert({
    where: { code: 'MOTO15' },
    update: {},
    create: {
      code: 'MOTO15',
      store: StoreType.dream_moto,
      type: CouponType.PERCENTAGE,
      value: 15,
      minOrder: 1999,
      maxDiscount: 1500,
      expiryDate: nextMonth,
      isActive: true,
    },
  });

  await prisma.coupon.upsert({
    where: { code: 'DECORE500' },
    update: {},
    create: {
      code: 'DECORE500',
      store: StoreType.dream_decore,
      type: CouponType.FIXED,
      value: 500,
      minOrder: 4999,
      expiryDate: nextMonth,
      isActive: true,
    },
  });

  // 6. Sample Customer, Address & Approved Review
  const customerHash = await bcrypt.hash('Customer@123', 10);
  const customer = await prisma.user.upsert({
    where: { email: 'arjun@dzone.test' },
    update: {},
    create: {
      name: 'Arjun Sharma',
      email: 'arjun@dzone.test',
      phone: '+919876543210',
      passwordHash: customerHash,
      role: UserRole.USER,
      status: CustomerStatus.ACTIVE,
      tag: 'VIP Rider',
    },
  });

  if ((await prisma.address.count({ where: { userId: customer.id } })) === 0) {
    await prisma.address.create({
      data: {
        userId: customer.id,
        name: 'Arjun Sharma',
        phone: '+919876543210',
        line1: 'Flat 402, Skyline Residency',
        line2: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560038',
        country: 'India',
        type: 'Home',
        isDefault: true,
      },
    });
  }

  const helmetId = productMap.get('DM-HLM-001')!;
  if ((await prisma.review.count({ where: { productId: helmetId } })) === 0) {
    await prisma.review.create({
      data: {
        productId: helmetId,
        userId: customer.id,
        authorName: 'Arjun Sharma',
        rating: 5,
        title: 'Whisper quiet on the highway',
        comment:
          'Super light carbon shell and zero buffeting at 120 kmph. Worth every rupee.',
        status: ReviewStatus.APPROVED,
        isFeatured: true,
      },
    });
    await prisma.product.update({
      where: { id: helmetId },
      data: { rating: 5, ratingCount: 1 },
    });
  }

  console.log('Seed completed successfully!');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
