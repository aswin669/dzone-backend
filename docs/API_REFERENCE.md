# D-Zone Backend API Reference (Requests, Responses & cURL)

- **Base URL**: `https://dzone-backend.onrender.com`
- **Swagger UI**: `https://dzone-backend.onrender.com/docs`
- **Store Enum Values**: `"dream-moto"` | `"dream-decore"`
- **Auth Header (Admin Routes)**: `Authorization: Bearer <accessToken>`

---

## Health Check

### `GET /health`

```bash
curl -X GET "https://dzone-backend.onrender.com/health"
```

**Response (`200 OK`)**
```json
{
  "status": "ok"
}
```

---

## 1. Admin Auth

### `POST /api/admin/auth/login`

**Request Body**
```json
{
  "email": "admin@dzone.local",
  "password": "Admin@123456"
}
```

**cURL**
```bash
curl -X POST "https://dzone-backend.onrender.com/api/admin/auth/login" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "admin@dzone.local",
    "password": "Admin@123456"
  }'
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0",
    "user": {
      "id": "b1f2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
      "email": "admin@dzone.local",
      "name": "D-Zone Admin",
      "role": "ADMIN"
    }
  }
}
```

### `POST /api/admin/auth/refresh`

Exchanges a refresh token for a new access + refresh token pair (old refresh token is revoked — rotation). Public endpoint, no `Authorization` header needed.

**Request Body**
```json
{
  "refreshToken": "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0"
}
```

**cURL**
```bash
curl -X POST "https://dzone-backend.onrender.com/api/admin/auth/refresh" \
  -H "Content-Type: application/json" \
  -d '{"refreshToken":"<REFRESH_TOKEN>"}'
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f809"
  }
}
```

**Errors**: `400` missing `refreshToken`, `401` invalid / expired / already-rotated token.

### `POST /api/admin/auth/logout`

Revokes a refresh token so it can no longer be exchanged. Public endpoint; idempotent (returns success even if the token is already revoked or unknown).

**Request Body**
```json
{
  "refreshToken": "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0"
}
```

**cURL**
```bash
curl -X POST "https://dzone-backend.onrender.com/api/admin/auth/logout" \
  -H "Content-Type: application/json" \
  -d '{"refreshToken":"<REFRESH_TOKEN>"}'
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "message": "Logged out successfully"
  }
}
```

---

## 2. Admin Category Management (`/api/admin/categories`)

> All routes below require `Authorization: Bearer <TOKEN>` with `ADMIN` role.

### `GET /api/admin/categories`

**Query Parameters (optional)**: `store` (`dream-moto` | `dream-decore`), `status` (`Active` | `Inactive`), `search`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/admin/categories?store=dream-moto&status=Active&search=helm" \
  -H "Authorization: Bearer <TOKEN>"
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": [
    {
      "id": "a1111111-1111-4111-8111-111111111111",
      "store": "dream-moto",
      "name": "Helmets",
      "slug": "helmets",
      "icon": "◒",
      "image": "https://dzone-backend.onrender.com/uploads/helmets.jpg",
      "description": "Full face and modular riding helmets",
      "subcategories": ["Full Face", "Modular"],
      "status": "Active",
      "sortOrder": 1,
      "productCount": 12,
      "createdAt": "2026-12-08T10:00:00.000Z",
      "updatedAt": "2026-12-08T10:00:00.000Z"
    }
  ]
}
```

### `GET /api/admin/categories/:id`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/admin/categories/a1111111-1111-4111-8111-111111111111" \
  -H "Authorization: Bearer <TOKEN>"
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "id": "a1111111-1111-4111-8111-111111111111",
    "store": "dream-moto",
    "name": "Helmets",
    "slug": "helmets",
    "icon": "◒",
    "image": "https://dzone-backend.onrender.com/uploads/helmets.jpg",
    "description": "Full face and modular riding helmets",
    "subcategories": ["Full Face", "Modular"],
    "status": "Active",
    "sortOrder": 1,
    "productCount": 12,
    "createdAt": "2026-12-08T10:00:00.000Z",
    "updatedAt": "2026-12-08T10:00:00.000Z"
  }
}
```

### `POST /api/admin/categories`

**Request Body**
```json
{
  "store": "dream-moto",
  "name": "Helmets",
  "slug": "helmets",
  "icon": "◒",
  "image": "https://cdn.example.com/helmets.jpg",
  "description": "Full face and modular riding helmets",
  "subcategories": ["Full Face", "Modular"],
  "status": "Active",
  "sortOrder": 1
}
```

**cURL**
```bash
curl -X POST "https://dzone-backend.onrender.com/api/admin/categories" \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "store": "dream-moto",
    "name": "Helmets",
    "slug": "helmets",
    "icon": "◒",
    "image": "https://cdn.example.com/helmets.jpg",
    "description": "Full face and modular riding helmets",
    "subcategories": ["Full Face", "Modular"],
    "status": "Active",
    "sortOrder": 1
  }'
```

**Response (`201 Created`)**
```json
{
  "status": "success",
  "data": {
    "id": "a1111111-1111-4111-8111-111111111111",
    "store": "dream-moto",
    "name": "Helmets",
    "slug": "helmets",
    "icon": "◒",
    "image": "https://cdn.example.com/helmets.jpg",
    "description": "Full face and modular riding helmets",
    "subcategories": ["Full Face", "Modular"],
    "status": "Active",
    "sortOrder": 1,
    "productCount": 0,
    "createdAt": "2026-12-08T10:00:00.000Z",
    "updatedAt": "2026-12-08T10:00:00.000Z"
  }
}
```

### `PUT` / `PATCH /api/admin/categories/:id`

**Request Body** (any subset of fields)
```json
{
  "name": "Riding Helmets",
  "subcategories": ["Full Face", "Modular", "Adventure"],
  "sortOrder": 2
}
```

**cURL**
```bash
curl -X PATCH "https://dzone-backend.onrender.com/api/admin/categories/a1111111-1111-4111-8111-111111111111" \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Riding Helmets",
    "subcategories": ["Full Face", "Modular", "Adventure"],
    "sortOrder": 2
  }'
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "id": "a1111111-1111-4111-8111-111111111111",
    "store": "dream-moto",
    "name": "Riding Helmets",
    "slug": "helmets",
    "icon": "◒",
    "image": "https://cdn.example.com/helmets.jpg",
    "description": "Full face and modular riding helmets",
    "subcategories": ["Full Face", "Modular", "Adventure"],
    "status": "Active",
    "sortOrder": 2,
    "productCount": 0,
    "createdAt": "2026-12-08T10:00:00.000Z",
    "updatedAt": "2026-12-08T10:05:00.000Z"
  }
}
```

### `PATCH /api/admin/categories/:id/status`

**Request Body**
```json
{
  "status": "Inactive"
}
```

**cURL**
```bash
curl -X PATCH "https://dzone-backend.onrender.com/api/admin/categories/a1111111-1111-4111-8111-111111111111/status" \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "status": "Inactive" }'
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "id": "a1111111-1111-4111-8111-111111111111",
    "store": "dream-moto",
    "name": "Riding Helmets",
    "slug": "helmets",
    "status": "Inactive",
    "sortOrder": 2,
    "productCount": 0,
    "createdAt": "2026-12-08T10:00:00.000Z",
    "updatedAt": "2026-12-08T10:06:00.000Z"
  }
}
```

### `DELETE /api/admin/categories/:id`

```bash
curl -X DELETE "https://dzone-backend.onrender.com/api/admin/categories/a1111111-1111-4111-8111-111111111111" \
  -H "Authorization: Bearer <TOKEN>"
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "id": "a1111111-1111-4111-8111-111111111111",
    "deleted": true
  }
}
```

**Error (`409 Conflict` if products are linked)**
```json
{
  "status": "error",
  "code": "CONFLICT",
  "message": "Cannot delete category with 3 linked product(s). Reassign or delete those products first."
}
```

---

## 3. Admin Product & Inventory Management (`/api/admin/products`, `/api/admin/inventory`)

### `GET /api/admin/products`

**Query Parameters (optional)**: `store`, `categoryId`, `status` (`Active` | `Draft` | `Archived`), `isFeatured` (`true` | `false`), `lowStock` (`true` | `false`), `lowStockThreshold` (default `5`), `search`, `page` (default `1`), `limit` (default `20`)

```bash
curl -X GET "https://dzone-backend.onrender.com/api/admin/products?store=dream-moto&page=1&limit=20" \
  -H "Authorization: Bearer <TOKEN>"
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": [
    {
      "id": "p1111111-1111-4111-8111-111111111111",
      "store": "dream-moto",
      "categoryId": "a1111111-1111-4111-8111-111111111111",
      "category": {
        "id": "a1111111-1111-4111-8111-111111111111",
        "name": "Helmets",
        "slug": "helmets"
      },
      "subcategory": "Full Face",
      "name": "Apex Carbon Helmet",
      "slug": "apex-carbon-helmet",
      "sku": "DM-HLM-001",
      "price": 299.99,
      "oldPrice": 349.99,
      "discount": 14,
      "stock": 15,
      "status": "Active",
      "isFeatured": true,
      "isBestseller": true,
      "tag": "BEST SELLER",
      "image": "https://cdn.example.com/helmet.jpg",
      "gallery": ["https://cdn.example.com/helmet-2.jpg"],
      "description": "Lightweight carbon fiber helmet",
      "specs": { "Safety Standard": "ECE 22.06", "Weight": "1450g" },
      "sizes": ["M", "L"],
      "colors": ["Matte Black"],
      "rating": 0,
      "ratingCount": 0,
      "variants": [
        {
          "id": "v1111111-1111-4111-8111-111111111111",
          "productId": "p1111111-1111-4111-8111-111111111111",
          "size": "M",
          "color": "Matte Black",
          "sku": "DM-HLM-001-M-BLK",
          "price": null,
          "stock": 10
        },
        {
          "id": "v2222222-2222-4222-8222-222222222222",
          "productId": "p1111111-1111-4111-8111-111111111111",
          "size": "L",
          "color": "Matte Black",
          "sku": "DM-HLM-001-L-BLK",
          "price": null,
          "stock": 5
        }
      ],
      "createdAt": "2026-12-08T10:10:00.000Z",
      "updatedAt": "2026-12-08T10:10:00.000Z"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

### `GET /api/admin/products/:id`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/admin/products/p1111111-1111-4111-8111-111111111111" \
  -H "Authorization: Bearer <TOKEN>"
```

**Response (`200 OK`)**: `{ "status": "success", "data": { ...productWithVariants } }`

### `POST /api/admin/products`

> If `variants` are provided, `product.stock` is automatically computed as the sum of variant stocks. If `oldPrice > price` and `discount` is omitted, `discount` is auto-computed.

**Request Body**
```json
{
  "store": "dream-moto",
  "categoryId": "a1111111-1111-4111-8111-111111111111",
  "subcategory": "Full Face",
  "name": "Apex Carbon Helmet",
  "slug": "apex-carbon-helmet",
  "sku": "DM-HLM-001",
  "price": 299.99,
  "oldPrice": 349.99,
  "status": "Active",
  "isFeatured": true,
  "isBestseller": true,
  "tag": "BEST SELLER",
  "image": "https://cdn.example.com/helmet.jpg",
  "gallery": ["https://cdn.example.com/helmet-2.jpg"],
  "description": "Lightweight carbon fiber helmet",
  "specs": {
    "Safety Standard": "ECE 22.06",
    "Weight": "1450g"
  },
  "sizes": ["M", "L"],
  "colors": ["Matte Black"],
  "variants": [
    { "size": "M", "color": "Matte Black", "sku": "DM-HLM-001-M-BLK", "stock": 10 },
    { "size": "L", "color": "Matte Black", "sku": "DM-HLM-001-L-BLK", "stock": 5 }
  ]
}
```

**cURL**
```bash
curl -X POST "https://dzone-backend.onrender.com/api/admin/products" \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "store": "dream-moto",
    "categoryId": "a1111111-1111-4111-8111-111111111111",
    "subcategory": "Full Face",
    "name": "Apex Carbon Helmet",
    "slug": "apex-carbon-helmet",
    "sku": "DM-HLM-001",
    "price": 299.99,
    "oldPrice": 349.99,
    "status": "Active",
    "isFeatured": true,
    "isBestseller": true,
    "tag": "BEST SELLER",
    "image": "https://cdn.example.com/helmet.jpg",
    "gallery": ["https://cdn.example.com/helmet-2.jpg"],
    "description": "Lightweight carbon fiber helmet",
    "specs": { "Safety Standard": "ECE 22.06", "Weight": "1450g" },
    "sizes": ["M", "L"],
    "colors": ["Matte Black"],
    "variants": [
      { "size": "M", "color": "Matte Black", "sku": "DM-HLM-001-M-BLK", "stock": 10 },
      { "size": "L", "color": "Matte Black", "sku": "DM-HLM-001-L-BLK", "stock": 5 }
    ]
  }'
```

**Response (`201 Created`)**: `{ "status": "success", "data": { ...createdProduct } }`

### `PUT` / `PATCH /api/admin/products/:id`

**Request Body** (partial update; passing `variants` replaces variants and recalculates total `stock`)
```json
{
  "price": 279.99,
  "tag": "RIDER PICK"
}
```

**cURL**
```bash
curl -X PATCH "https://dzone-backend.onrender.com/api/admin/products/p1111111-1111-4111-8111-111111111111" \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "price": 279.99, "tag": "RIDER PICK" }'
```

**Response (`200 OK`)**: `{ "status": "success", "data": { ...updatedProduct } }`

### `PATCH /api/admin/products/:id/status`

**Request Body** (at least one of `status` or `isFeatured`)
```json
{
  "status": "Draft",
  "isFeatured": false
}
```

**cURL**
```bash
curl -X PATCH "https://dzone-backend.onrender.com/api/admin/products/p1111111-1111-4111-8111-111111111111/status" \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "status": "Draft", "isFeatured": false }'
```

**Response (`200 OK`)**: `{ "status": "success", "data": { ...updatedProduct } }`

### `PATCH /api/admin/products/:id/stock`

**Request Body** (omit `variantId` to update product stock directly; include `variantId` to update a variant and auto-recompute parent product `stock`)
```json
{
  "variantId": "v2222222-2222-4222-8222-222222222222",
  "stock": 2
}
```

**cURL**
```bash
curl -X PATCH "https://dzone-backend.onrender.com/api/admin/products/p1111111-1111-4111-8111-111111111111/stock" \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "variantId": "v2222222-2222-4222-8222-222222222222",
    "stock": 2
  }'
```

**Response (`200 OK`)**: `{ "status": "success", "data": { ...updatedProductWithRecomputedStock } }`

### `GET /api/admin/inventory/low-stock`

**Query Parameters (optional)**: `store`, `limit` or `threshold` (default `5`)

```bash
curl -X GET "https://dzone-backend.onrender.com/api/admin/inventory/low-stock?limit=5&store=dream-moto" \
  -H "Authorization: Bearer <TOKEN>"
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": [
    {
      "productId": "p1111111-1111-4111-8111-111111111111",
      "productName": "Apex Carbon Helmet",
      "store": "dream-moto",
      "sku": "DM-HLM-001",
      "productStock": 12,
      "variantId": "v2222222-2222-4222-8222-222222222222",
      "variantSku": "DM-HLM-001-L-BLK",
      "size": "L",
      "color": "Matte Black",
      "stock": 2
    }
  ],
  "meta": {
    "threshold": 5,
    "count": 1
  }
}
```

### `DELETE /api/admin/products/:id`

```bash
curl -X DELETE "https://dzone-backend.onrender.com/api/admin/products/p1111111-1111-4111-8111-111111111111" \
  -H "Authorization: Bearer <TOKEN>"
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "id": "p1111111-1111-4111-8111-111111111111",
    "deleted": true
  }
}
```

---

## 4. Admin Media Upload (`/api/admin/upload`)

### `POST /api/admin/upload`

**Request**: `multipart/form-data` with field `file` (allowed: `jpeg`, `png`, `webp`, `gif`, `svg`, `avif`, max 10 MB)

```bash
curl -X POST "https://dzone-backend.onrender.com/api/admin/upload" \
  -H "Authorization: Bearer <TOKEN>" \
  -F "file=@./helmet.png"
```

**Response (`201 Created`)**
```json
{
  "status": "success",
  "data": {
    "url": "https://dzone-backend.onrender.com/uploads/1765190000000-a1b2c3d4e5f6-helmet.png",
    "filename": "1765190000000-a1b2c3d4e5f6-helmet.png",
    "mimeType": "image/png",
    "size": 48210
  }
}
```

---

## 5. Public Storefront APIs (`/api/*`)

### `GET /api/categories`

**Query Parameters (optional)**: `store` (`dream-moto` | `dream-decore`)

```bash
curl -X GET "https://dzone-backend.onrender.com/api/categories?store=dream-moto"
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": [
    {
      "id": "a1111111-1111-4111-8111-111111111111",
      "store": "dream-moto",
      "name": "Helmets",
      "slug": "helmets",
      "icon": "◒",
      "image": "https://cdn.example.com/helmets.jpg",
      "description": "Full face and modular riding helmets",
      "subcategories": ["Full Face", "Modular"],
      "status": "Active",
      "sortOrder": 1,
      "productCount": 8,
      "createdAt": "2026-12-08T10:00:00.000Z",
      "updatedAt": "2026-12-08T10:00:00.000Z"
    }
  ]
}
```

### `GET /api/categories/:slug`

**Query Parameters (optional)**: `store`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/categories/helmets?store=dream-moto"
```

**Response (`200 OK`)**: `{ "status": "success", "data": { ...activeCategory } }`

### `GET /api/products`

**Query Parameters (optional)**: `store`, `category` (category UUID or slug), `subcategory`, `search`, `minPrice`, `maxPrice`, `isFeatured`, `isBestseller`, `sort` (`price_asc` | `price_desc` | `rating` | `newest`), `page` (default `1`), `limit` (default `20`)

```bash
curl -X GET "https://dzone-backend.onrender.com/api/products?store=dream-moto&category=helmets&sort=price_asc&page=1&limit=12"
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": [
    {
      "id": "p1111111-1111-4111-8111-111111111111",
      "store": "dream-moto",
      "categoryId": "a1111111-1111-4111-8111-111111111111",
      "category": { "id": "a1111111-1111-4111-8111-111111111111", "name": "Helmets", "slug": "helmets" },
      "subcategory": "Full Face",
      "name": "Apex Carbon Helmet",
      "slug": "apex-carbon-helmet",
      "sku": "DM-HLM-001",
      "price": 299.99,
      "oldPrice": 349.99,
      "discount": 14,
      "stock": 15,
      "status": "Active",
      "isFeatured": true,
      "isBestseller": true,
      "tag": "BEST SELLER",
      "image": "https://cdn.example.com/helmet.jpg",
      "gallery": ["https://cdn.example.com/helmet-2.jpg"],
      "description": "Lightweight carbon fiber helmet",
      "specs": { "Safety Standard": "ECE 22.06" },
      "sizes": ["M", "L"],
      "colors": ["Matte Black"],
      "rating": 0,
      "ratingCount": 0,
      "variants": [
        { "id": "v1111111-1111-4111-8111-111111111111", "productId": "p1111111-1111-4111-8111-111111111111", "size": "M", "color": "Matte Black", "sku": "DM-HLM-001-M-BLK", "price": null, "stock": 10 }
      ],
      "createdAt": "2026-12-08T10:10:00.000Z",
      "updatedAt": "2026-12-08T10:10:00.000Z"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 12,
    "total": 1,
    "totalPages": 1
  }
}
```

### `GET /api/products/bestsellers`

**Query Parameters (optional)**: `store`, `limit` (default `12`, max `50`)

```bash
curl -X GET "https://dzone-backend.onrender.com/api/products/bestsellers?limit=8"
```

**Response (`200 OK`)**: `{ "status": "success", "data": [ ...bestsellerProducts ] }`

### `GET /api/products/:idOrSlug`

**Query Parameters (optional)**: `store`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/products/apex-carbon-helmet"
```

**Response (`200 OK`)**: `{ "status": "success", "data": { ...activeProductWithVariants } }`

### `POST /api/products/check-stock`

**Request Body**
```json
[
  {
    "productId": "p1111111-1111-4111-8111-111111111111",
    "size": "M",
    "color": "Matte Black",
    "qty": 3
  },
  {
    "productId": "p1111111-1111-4111-8111-111111111111",
    "size": "L",
    "color": "Matte Black",
    "qty": 10
  }
]
```

**cURL**
```bash
curl -X POST "https://dzone-backend.onrender.com/api/products/check-stock" \
  -H "Content-Type: application/json" \
  -d '[
    { "productId": "p1111111-1111-4111-8111-111111111111", "size": "M", "color": "Matte Black", "qty": 3 },
    { "productId": "p1111111-1111-4111-8111-111111111111", "size": "L", "color": "Matte Black", "qty": 10 }
  ]'
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "allAvailable": false,
    "items": [
      {
        "productId": "p1111111-1111-4111-8111-111111111111",
        "size": "M",
        "color": "Matte Black",
        "requestedQty": 3,
        "availableStock": 10,
        "available": true
      },
      {
        "productId": "p1111111-1111-4111-8111-111111111111",
        "size": "L",
        "color": "Matte Black",
        "requestedQty": 10,
        "availableStock": 5,
        "available": false,
        "reason": "Insufficient variant stock"
      }
    ]
  }
}
```

---

## Common Error Format

```json
{
  "status": "error",
  "code": "BAD_REQUEST",
  "message": "Invalid product payload",
  "details": {}
}
```
Common error codes: `BAD_REQUEST` (`400`), `UNAUTHORIZED` (`401`), `FORBIDDEN` (`403`), `NOT_FOUND` (`404`), `CONFLICT` (`409`).

---

## 6. Customer Auth (`/api/auth`)

### `POST /api/auth/register`

```bash
curl -X POST "https://dzone-backend.onrender.com/api/auth/register" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "rider@dzone.test",
    "password": "Password123!",
    "name": "Aarav Rider"
  }'
```

**Response (`201 Created`)**
```json
{
  "status": "success",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0",
    "user": {
      "id": "cm4x9abc00000...",
      "email": "rider@dzone.test",
      "name": "Aarav Rider",
      "role": "USER"
    }
  }
}
```

### `POST /api/auth/login`

```bash
curl -X POST "https://dzone-backend.onrender.com/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "rider@dzone.test",
    "password": "Password123!"
  }'
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0",
    "user": {
      "id": "cm4x9abc00000...",
      "email": "rider@dzone.test",
      "name": "Aarav Rider",
      "role": "USER"
    }
  }
}
```

### `POST /api/auth/refresh`

Exchanges a refresh token for a new access + refresh token pair (old refresh token is revoked — rotation). Public endpoint, no `Authorization` header needed.

**Request Body**
```json
{
  "refreshToken": "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0"
}
```

**cURL**
```bash
curl -X POST "https://dzone-backend.onrender.com/api/auth/refresh" \
  -H "Content-Type: application/json" \
  -d '{"refreshToken":"<REFRESH_TOKEN>"}'
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f809"
  }
}
```

**Errors**: `400` missing `refreshToken`, `401` invalid / expired / already-rotated token.

### `POST /api/auth/logout`

Revokes a refresh token so it can no longer be exchanged. Public endpoint; idempotent (returns success even if the token is already revoked or unknown).

**Request Body**
```json
{
  "refreshToken": "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0"
}
```

**cURL**
```bash
curl -X POST "https://dzone-backend.onrender.com/api/auth/logout" \
  -H "Content-Type: application/json" \
  -d '{"refreshToken":"<REFRESH_TOKEN>"}'
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "message": "Logged out successfully"
  }
}
```

---

## 7. Unified Storefront Orders (`/api/orders`)

### `POST /api/orders` (Auto-Splits Multi-Store Carts)

> Works with or without `Authorization: Bearer <TOKEN>` (attaches `userId` when logged in). If `items` span both `dream-moto` and `dream-decore`, creates 2 `Order` rows sharing `checkoutId`.

```bash
curl -X POST "https://dzone-backend.onrender.com/api/orders" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "customerName": "Aarav Rider",
    "customerEmail": "rider@dzone.test",
    "customerPhone": "+919876543210",
    "shippingAddress": {
      "line1": "123 MG Road",
      "city": "Bengaluru",
      "state": "KA",
      "postalCode": "560001",
      "country": "India"
    },
    "paymentMethod": "ONLINE",
    "items": [
      { "productId": "cm4x9moto0001...", "size": "M", "color": "Matte Black", "qty": 1 },
      { "productId": "cm4x9decore0002...", "qty": 1 }
    ]
  }'
```

**Response (`201 Created`)**
```json
{
  "status": "success",
  "data": {
    "checkoutId": "CHK-A1B2C3D4",
    "grandTotal": 3599,
    "orders": [
      {
        "id": "cm4x9ord0001...",
        "checkoutId": "CHK-A1B2C3D4",
        "orderNumber": "DM-48291-A1",
        "store": "dream-moto",
        "subtotal": 500,
        "shippingFee": 99,
        "total": 599,
        "paymentMethod": "ONLINE",
        "paymentStatus": "PAID",
        "orderStatus": "CONFIRMED",
        "items": []
      },
      {
        "id": "cm4x9ord0002...",
        "checkoutId": "CHK-A1B2C3D4",
        "orderNumber": "DD-73104-B2",
        "store": "dream-decore",
        "subtotal": 3000,
        "shippingFee": 0,
        "total": 3000,
        "paymentMethod": "ONLINE",
        "paymentStatus": "PAID",
        "orderStatus": "CONFIRMED",
        "items": []
      }
    ]
  }
}
```

### `GET /api/orders/my`

> Pass `?store=dream-moto` (`DREAM_MOTO`) on Dream Moto, `?store=dream-decore` (`DREAM_DECORE`) on Dream Decore, or omit `?store=` on D-Zone Parent to get orders from both stores.

```bash
curl -X GET "https://dzone-backend.onrender.com/api/orders/my?store=dream-moto" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>"
```

### `GET /api/orders/:id`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/orders/cm4x9ord0001..." \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>"
```

---

## 8. Admin Orders (`/api/admin/orders`)

### `GET /api/admin/orders`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/admin/orders?store=dream-moto&orderStatus=CONFIRMED&page=1&limit=20" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

### `PATCH /api/admin/orders/:id/status`

```bash
curl -X PATCH "https://dzone-backend.onrender.com/api/admin/orders/cm4x9ord0001.../status" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "orderStatus": "SHIPPED", "paymentStatus": "PAID" }'
```

---

## 9. Public Marketing & Coupon Validation (`/api/marketing`, `/api/coupons`)

### `GET /api/marketing/banners`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/marketing/banners?store=dream-moto"
```

### `GET /api/marketing/flash-sales`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/marketing/flash-sales?store=dream-moto"
```

### `GET /api/marketing/deals`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/marketing/deals?store=dream-moto"
```

### `POST /api/coupons/validate`

```bash
curl -X POST "https://dzone-backend.onrender.com/api/coupons/validate" \
  -H "Content-Type: application/json" \
  -d '{
    "code": "MOTO20",
    "store": "dream-moto",
    "subtotal": 2000
  }'
```

**Response (`200 OK`)**
```json
{
  "status": "success",
  "data": {
    "valid": true,
    "code": "MOTO20",
    "type": "PERCENTAGE",
    "value": 20,
    "discount": 300
  }
}
```

---

## 10. Admin Marketing & Coupons (`/api/admin/banners`, `/flash-sales`, `/deals`, `/coupons`)

> All routes below require `Authorization: Bearer <ADMIN_TOKEN>`.

### Banners (`GET`, `POST`, `PATCH /:id`, `DELETE /:id`)
```bash
curl -X POST "https://dzone-backend.onrender.com/api/admin/banners" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "store": "dream-moto",
    "title": "Monsoon Gear Sale",
    "desktopImage": "https://cdn.example.com/banner.jpg",
    "sortOrder": 1,
    "isActive": true
  }'
```

### Flash Sales (`GET`, `POST`, `PATCH /:id`, `DELETE /:id`)
```bash
curl -X POST "https://dzone-backend.onrender.com/api/admin/flash-sales" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "store": "dream-moto",
    "name": "Weekend Lightning Sale",
    "discountPercent": 25,
    "productIds": ["cm4x9moto0001..."],
    "startTime": "2026-12-08T00:00:00.000Z",
    "endTime": "2026-12-10T23:59:59.000Z"
  }'
```

### Limited Deals (`GET`, `POST`, `PATCH /:id`, `DELETE /:id`)
```bash
curl -X POST "https://dzone-backend.onrender.com/api/admin/deals" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "store": "dream-moto",
    "productId": "cm4x9moto0001...",
    "dealPrice": 1199,
    "originalPrice": 1500,
    "endTime": "2026-12-10T23:59:59.000Z"
  }'
```

### Coupons (`GET`, `POST`, `PATCH /:id`, `DELETE /:id`)
```bash
curl -X POST "https://dzone-backend.onrender.com/api/admin/coupons" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "code": "MOTO20",
    "store": "dream-moto",
    "type": "PERCENTAGE",
    "value": 20,
    "minOrder": 1000,
    "maxDiscount": 300,
    "expiryDate": "2026-12-31T23:59:59.000Z"
  }'
```

---

## 11. Admin RBAC (`/api/admin/auth`, `/api/admin/roles`, `/api/admin/users`)

### `GET /api/admin/auth/me`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/admin/auth/me" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

### `GET /api/admin/roles` & `POST /api/admin/roles` (Super Admin)

```bash
curl -X POST "https://dzone-backend.onrender.com/api/admin/roles" \
  -H "Authorization: Bearer <SUPER_ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Support Agent",
    "description": "Orders support",
    "permissions": ["orders"]
  }'
```

### `GET /api/admin/users`, `POST`, `PATCH /:id`, `DELETE /:id` (Super Admin)

```bash
curl -X POST "https://dzone-backend.onrender.com/api/admin/users" \
  -H "Authorization: Bearer <SUPER_ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Riya Support",
    "email": "riya@dzone.local",
    "password": "Password123!",
    "roleId": "cm4x9role0001..."
  }'
```

---

## 12. Store Settings (`/api/settings`, `/api/admin/settings`)

### `GET /api/settings?store=dream-moto` (Public)

```bash
curl -X GET "https://dzone-backend.onrender.com/api/settings?store=dream-moto"
```

### `GET /api/admin/settings?store=dream-moto` (Admin)

```bash
curl -X GET "https://dzone-backend.onrender.com/api/admin/settings?store=dream-moto" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

### `PUT /api/admin/settings/:store` (Admin)

```bash
curl -X PUT "https://dzone-backend.onrender.com/api/admin/settings/dream-moto" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "storeName": "DREAM MOTO",
    "tagline": "Ride Beyond Limits",
    "freeShippingThreshold": 999,
    "standardShippingFee": 99,
    "taxPercentage": 18,
    "gstin": "29ABCDE1234F1Z5",
    "gateways": { "razorpay": true, "upi": true, "cod": true },
    "socialLinks": { "instagram": "https://instagram.com/dreammoto" }
  }'
```

---

## 13. Password Reset (`/api/auth/forgot-password`, `/api/auth/reset-password`)

### `POST /api/auth/forgot-password`

```bash
curl -X POST "https://dzone-backend.onrender.com/api/auth/forgot-password" \
  -H "Content-Type: application/json" \
  -d '{ "email": "rider@dzone.test" }'
```

### `POST /api/auth/reset-password`

```bash
curl -X POST "https://dzone-backend.onrender.com/api/auth/reset-password" \
  -H "Content-Type: application/json" \
  -d '{ "token": "<RAW_RESET_TOKEN>", "newPassword": "NewPassword123!" }'
```

---

## 14. Customer Profile & Saved Addresses (`/api/account`)

> All routes below require `Authorization: Bearer <CUSTOMER_TOKEN>`.

### `GET /api/account/me` & `PATCH /api/account/me`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/account/me" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>"

curl -X PATCH "https://dzone-backend.onrender.com/api/account/me" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "name": "Aarav Sharma", "phone": "+919876543210" }'
```

### `GET`, `POST`, `PATCH /:id`, `DELETE /:id` `/api/account/addresses`

```bash
curl -X POST "https://dzone-backend.onrender.com/api/account/addresses" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Aarav Sharma",
    "phone": "+919876543210",
    "line1": "Flat 402, Skyline Residency",
    "line2": "Indiranagar",
    "city": "Bengaluru",
    "state": "Karnataka",
    "postalCode": "560038",
    "country": "India",
    "type": "Home",
    "isDefault": true
  }'

curl -X GET "https://dzone-backend.onrender.com/api/account/addresses" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>"

curl -X DELETE "https://dzone-backend.onrender.com/api/account/addresses/<ADDRESS_ID>" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>"
```

---

## 15. Admin Customers Directory (`/api/admin/customers`)

> Requires `Authorization: Bearer <ADMIN_TOKEN>` with `customers` (or `all`) permission.

### `GET /api/admin/customers`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/admin/customers?store=dream-moto&status=ACTIVE&page=1&limit=20" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

### `GET /api/admin/customers/:id`

```bash
curl -X GET "https://dzone-backend.onrender.com/api/admin/customers/<CUSTOMER_ID>" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

### `PATCH /api/admin/customers/:id`

```bash
curl -X PATCH "https://dzone-backend.onrender.com/api/admin/customers/<CUSTOMER_ID>" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "status": "ACTIVE",
    "tag": "VIP Rider",
    "notes": "Frequent touring gear buyer"
  }'
```

---

## 16. Order Tracking, Cancellation & Admin Order Detail

### `GET /api/orders/track/:orderNumber` (Public)

```bash
curl -X GET "https://dzone-backend.onrender.com/api/orders/track/DM-48291-A1"
```

### `PATCH /api/orders/:id/cancel` (Customer Protected)

```bash
curl -X PATCH "https://dzone-backend.onrender.com/api/orders/cm4x9ord0001.../cancel" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "reason": "Ordered wrong size" }'
```

### `GET /api/admin/orders/:id` & `PATCH /api/admin/orders/:id/status` (Admin)

```bash
curl -X GET "https://dzone-backend.onrender.com/api/admin/orders/cm4x9ord0001..." \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

curl -X PATCH "https://dzone-backend.onrender.com/api/admin/orders/cm4x9ord0001.../status" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "orderStatus": "SHIPPED",
    "paymentStatus": "PAID",
    "courier": "BlueDart Express",
    "awb": "BLU-88421094",
    "currentStage": 3,
    "trackingStages": [
      { "name": "Order Placed", "time": "2026-12-08 10:00", "done": true, "desc": "Order confirmed." },
      { "name": "In Transit", "time": "2026-12-08 17:00", "done": true, "desc": "In transit." }
    ]
  }'
```

---

## 17. Product Reviews (`/api/products/:productId/reviews`, `/api/reviews/featured`, `/api/admin/reviews`)

```bash
# Public: Approved reviews for a product
curl -X GET "https://dzone-backend.onrender.com/api/products/<PRODUCT_ID>/reviews"

# Public: Featured reviews
curl -X GET "https://dzone-backend.onrender.com/api/reviews/featured?store=dream-moto&limit=6"

# Customer/Public: Submit review
curl -X POST "https://dzone-backend.onrender.com/api/products/<PRODUCT_ID>/reviews" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "rating": 5, "title": "Quiet on highways", "comment": "Great aerodynamics." }'

# Admin: List / Moderate / Delete reviews (requires reviews_moderate permission)
curl -X GET "https://dzone-backend.onrender.com/api/admin/reviews?store=dream-moto&status=PENDING" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

curl -X PATCH "https://dzone-backend.onrender.com/api/admin/reviews/<REVIEW_ID>" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "status": "APPROVED", "isFeatured": true }'

curl -X DELETE "https://dzone-backend.onrender.com/api/admin/reviews/<REVIEW_ID>" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

---

## 18. Wishlist (`/api/wishlist`)

```bash
curl -X GET "https://dzone-backend.onrender.com/api/wishlist?store=dream-moto" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>"

curl -X POST "https://dzone-backend.onrender.com/api/wishlist/toggle" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "productId": "<PRODUCT_ID>" }'

curl -X POST "https://dzone-backend.onrender.com/api/wishlist/sync" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "productIds": ["<PRODUCT_ID_1>", "<PRODUCT_ID_2>"] }'

curl -X DELETE "https://dzone-backend.onrender.com/api/wishlist/<PRODUCT_ID>" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>"
```

---

## 19. Analytics, Orders CSV Export & Contact Inquiries

```bash
# Admin: Analytics Overview
curl -X GET "https://dzone-backend.onrender.com/api/admin/analytics/overview?store=dream-moto&days=30" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

# Admin: Export Orders CSV
curl -X GET "https://dzone-backend.onrender.com/api/admin/orders/export?store=dream-moto" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -o orders.csv

# Public: Submit Contact Form
curl -X POST "https://dzone-backend.onrender.com/api/contact" \
  -H "Content-Type: application/json" \
  -d '{
    "store": "dream-moto",
    "name": "Aarav Sharma",
    "email": "aarav@dzone.test",
    "subject": "Bulk Helmet Order",
    "message": "Looking for 10 helmets."
  }'

# Admin: List & Update Contact Inquiries
curl -X GET "https://dzone-backend.onrender.com/api/admin/contacts?status=NEW" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

curl -X PATCH "https://dzone-backend.onrender.com/api/admin/contacts/<INQUIRY_ID>" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "status": "RESOLVED" }'
```

---

## 20. Server-Side Cart (`/api/cart`)

> Accepts either `Authorization: Bearer <CUSTOMER_TOKEN>` or `x-cart-id: <GUEST_CART_ID>` header.

```bash
# Get Cart (with live stock, unitPrice, subtotal, storeSubtotals)
curl -X GET "http://localhost:4000/api/cart" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>"

# Add Item to Cart (or use -H "x-cart-id: guest-123" for guests)
curl -X POST "http://localhost:4000/api/cart/items" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "productId": "<PRODUCT_ID>", "size": "M", "color": "Matte Black", "qty": 2 }'

# Update Item Quantity (removes item if qty <= 0)
curl -X PATCH "http://localhost:4000/api/cart/items/<ITEM_ID>" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "qty": 1 }'

# Remove Single Item
curl -X DELETE "http://localhost:4000/api/cart/items/<ITEM_ID>" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>"

# Clear Cart
curl -X DELETE "http://localhost:4000/api/cart" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>"

# Merge Guest Cart / localStorage Items on Login
curl -X POST "http://localhost:4000/api/cart/merge" \
  -H "Authorization: Bearer <CUSTOMER_TOKEN>" \
  -H "x-cart-id: guest-123" \
  -H "Content-Type: application/json" \
  -d '{ "items": [{ "productId": "<PRODUCT_ID>", "qty": 1 }] }'
```

---

## 21. Visitor Analytics, Dashboard, Audit Logs, Notifications & Global Search

```bash
# Public: Track Storefront Visitor Event
curl -X POST "http://localhost:4000/api/analytics/track" \
  -H "Content-Type: application/json" \
  -d '{
    "store": "dream-moto",
    "sessionId": "sess_9f8a7b6c",
    "visitorId": "vis_12345abc",
    "path": "/product/cm4x9moto0001",
    "title": "Carbon Pro Helmet",
    "referrer": "https://instagram.com",
    "utmSource": "instagram",
    "deviceType": "Mobile",
    "durationSeconds": 45
  }'

# Admin: Visitor Analytics
curl -X GET "http://localhost:4000/api/admin/analytics/visitors?store=dream-moto&days=30" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

# Admin: Dashboard Time-Series & Breakdown
curl -X GET "http://localhost:4000/api/admin/analytics/dashboard?store=dream-moto&range=daily&days=30" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

# Super Admin: Audit Logs & Login History
curl -X GET "http://localhost:4000/api/admin/audit-logs?page=1&limit=20" \
  -H "Authorization: Bearer <SUPER_ADMIN_TOKEN>"

curl -X GET "http://localhost:4000/api/admin/login-history?page=1&limit=20" \
  -H "Authorization: Bearer <SUPER_ADMIN_TOKEN>"

# Admin: Notifications Bell
curl -X GET "http://localhost:4000/api/admin/notifications?store=dream-moto" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

curl -X PATCH "http://localhost:4000/api/admin/notifications/<ID>/read" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

curl -X POST "http://localhost:4000/api/admin/notifications/read-all" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{ "store": "dream-moto" }'

# Admin: Global Search
curl -X GET "http://localhost:4000/api/admin/search?q=helmet&store=dream-moto&limit=5" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```
