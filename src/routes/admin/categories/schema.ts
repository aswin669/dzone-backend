export const categoryEntitySchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    store: { type: 'string', enum: ['dream-moto', 'dream-decore'] },
    name: { type: 'string' },
    slug: { type: 'string' },
    icon: { type: ['string', 'null'] },
    image: { type: ['string', 'null'] },
    description: { type: ['string', 'null'] },
    subcategories: { type: 'array', items: { type: 'string' } },
    status: { type: 'string', enum: ['Active', 'Inactive'] },
    sortOrder: { type: 'integer' },
    productCount: { type: 'integer' },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
} as const;
