const STORE_ENUM = ['d-zone', 'dream-moto', 'dream-decore'] as const;

const categoryBaseProperties = {
  id: { type: 'string' },
  store: { type: ['string', 'null'], enum: [...STORE_ENUM, null] },
  stores: {
    type: 'array',
    items: { type: 'string', enum: STORE_ENUM },
  },
  name: { type: 'string' },
  slug: { type: 'string' },
  icon: { type: ['string', 'null'] },
  image: { type: ['string', 'null'] },
  bannerImage: { type: ['string', 'null'] },
  description: { type: ['string', 'null'] },
  subcategories: { type: 'array', items: { type: 'string' } },
  status: { type: 'string', enum: ['Active', 'Inactive'] },
  isVisible: { type: 'boolean' },
  sortOrder: { type: 'integer' },
  seoTitle: { type: ['string', 'null'] },
  seoDescription: { type: ['string', 'null'] },
  parentId: { type: ['string', 'null'] },
  productCount: { type: 'integer' },
  createdAt: { type: 'string', format: 'date-time' },
  updatedAt: { type: 'string', format: 'date-time' },
} as const;

/** A subcategory (no further nesting). */
export const subcategoryEntitySchema = {
  type: 'object',
  properties: categoryBaseProperties,
} as const;

export const categoryEntitySchema = {
  type: 'object',
  properties: {
    ...categoryBaseProperties,
    children: { type: 'array', items: subcategoryEntitySchema },
  },
} as const;
