# GroZaar Backend Features and Implementation

## 1. Purpose and current status

This document describes the backend implementation in this repository as inspected on 2026-12-05. It covers the API, data models, external integrations, local setup, and the known implementation gaps.

The project is an Express.js and MongoDB backend for a grocery ecommerce application. It contains working feature areas, legacy endpoints, and newer in-progress work. An endpoint existing in the route table does not necessarily mean its workflow is production-ready. Read the limitations in [Section 10](#10-known-gaps-and-production-readiness) before enabling checkout or payment features in production.

## 2. Technology and architecture

- **Runtime:** Node.js with ES modules.
- **HTTP API:** Express 4.
- **Database:** MongoDB through Mongoose.
- **Authentication:** JWT bearer tokens; user and admin middleware.
- **Uploads and images:** Multer and Cloudinary.
- **Payments:** Stripe Checkout and Razorpay integration code.
- **Bulk product import:** ExcelJS, Google Drive, Cloudinary, BullMQ, and Redis.
- **Tests:** Node's built-in test runner (`node --test`).

### Request flow

1. `index.js` loads environment configuration and sets up logging, CORS, JSON parsing, cookies, Helmet, and `/healthz`.
2. Express mounts resource routers at `/user`, `/category`, `/subcategory`, `/product`, `/cart`, `/address`, `/order`, `/payments`, and `/file`.
3. Route middleware applies JWT authentication and, on selected product routes, admin-role checks.
4. Controllers validate/process requests and call Mongoose models or services.
5. MongoDB stores users, products, carts, orders, addresses, catalog data, payments, import jobs, and checkout reservations.

There is no global `/api` prefix in the current `index.js`.

## 3. Feature summary

| Area | Current implementation |
|---|---|
| Accounts | Registration, email verification, login/logout, token refresh, profile updates, forgot-password OTP and reset flows |
| Catalog | Category and subcategory create/read/update/delete route surfaces |
| Products | Product create/read/update/delete, category filtering, paginated listing, name search, image upload, and product validation |
| Cart | Add an item, fetch cart with product details, update quantity, and remove an item |
| Addresses | Create, retrieve, update, and disable address records |
| Orders | COD order creation, order listing/details/status routes, deletion, and admin-facing order records |
| Payments | Stripe Checkout/webhook code and Razorpay order creation/payment verification code |
| Shipping labels | Create and retrieve shipping-label records |
| Product import | Workbook template, synchronous validation/import, and asynchronous queued import jobs |
| Checkout reservations | New reservation model and endpoints for stock reservation, confirmation, and release; not yet integrated with payment/order lifecycle |
| Frontend redesign and API performance work | Planning only; this backend repository does not contain the frontend workspace or measured before/after API benchmarks |

## 4. API reference

All paths below are relative to the repository's root server URL, for example `http://localhost:3000`.

### 4.1 Health and root

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/healthz` | Public | Basic process health response (`ok`) |
| GET | `/` | Public | Returns a server-running message |

### 4.2 Users — `/user`

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/user/register` | Public | Register a user |
| POST | `/user/verify-email` | Public | Verify an email |
| POST | `/user/login` | Public | Authenticate and issue tokens |
| GET | `/user/logout` | Authenticated | Log out the current user |
| PUT | `/user/upload-avatar` | Public at route level | Upload a user avatar |
| PUT | `/user/update-user` | Authenticated | Update the current user's details |
| PUT | `/user/forgot-password` | Public | Start password recovery |
| PUT | `/user/verify-forgot-password-otp` | Public | Verify recovery OTP |
| PUT | `/user/reset-password` | Public | Reset a password |
| POST | `/user/refresh-token` | Public | Refresh an access token |
| GET | `/user/user-details` | Authenticated | Retrieve current user details |
| POST | `/user/idDetails` | Authenticated | Retrieve user records by IDs |

### 4.3 Categories — `/category`

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/category/add-category` | Public at route level | Add a category |
| GET | `/category/get` | Public | List categories |
| PUT | `/category/update` | Public at route level | Update a category |
| PUT | `/category/assignCategoryIdToExisting` | Public at route level | Assign category IDs to existing data |
| DELETE | `/category/delete` | Authenticated | Delete a category |

### 4.4 Subcategories — `/subcategory`

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/subcategory/create` | Public at route level | Create a subcategory |
| POST | `/subcategory/get` | Public | Retrieve subcategories |
| PUT | `/subcategory/update` | Public at route level | Update a subcategory |
| PUT | `/subcategory/assignSubCategoryIdToExisting` | Public at route level | Assign subcategory IDs to existing data |
| DELETE | `/subcategory/delete` | Public at route level | Delete a subcategory |

### 4.5 Products — `/product`

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/product/create` | Authenticated admin | Create a product using shared product validation |
| POST | `/product/get` | Public | List products with page/limit parameters |
| POST | `/product/get-product-by-category` | Public | List products by category |
| POST | `/product/get-pruduct-by-category-and-subcategory` | Public | List products by category and subcategory (path spelling is as currently implemented) |
| POST | `/product/get-product-details` | Public | Retrieve a product by product ID |
| POST | `/product/search-product` | Public | Case-insensitive product-name search with pagination |
| PUT | `/product/update-product-details` | Authenticated admin | Update a product |
| DELETE | `/product/delete-product` | Authenticated admin | Delete a product |
| POST | `/product/download-template` | Public | Download the import workbook template |
| POST | `/product/import/validate` | Authenticated admin | Validate an uploaded workbook without creating products |
| POST | `/product/import` | Authenticated admin | Validate and synchronously import a workbook |
| POST | `/product/import/jobs` | Authenticated admin | Queue an asynchronous workbook import |
| GET | `/product/import/jobs/:jobId` | Authenticated admin | Retrieve the requesting admin's import job status/report |

### 4.6 Cart — `/cart`

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/cart/create` | Authenticated | Add a product to the user's cart |
| GET | `/cart/get` | Authenticated | Retrieve cart items with product details |
| PUT | `/cart/update-qty` | Authenticated | Change a cart item's quantity |
| DELETE | `/cart/delete-cart-item` | Authenticated | Remove a cart item |

### 4.7 Addresses — `/address`

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/address/create` | Authenticated | Add an address |
| GET | `/address/get` | Authenticated | List the user's addresses |
| PUT | `/address/update` | Authenticated | Update an address |
| DELETE | `/address/disable` | Authenticated | Disable an address |

### 4.8 Orders — `/order`

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/order/cash-on-delivery` | Authenticated | Create a COD order and admin-order record |
| POST | `/order/checkout` | Public at route level | Create a Stripe Checkout session |
| POST | `/order/webhook` | Public at route level | Receive Stripe webhook events |
| GET | `/order/order-list` | Authenticated | List the current user's orders and attach address details |
| POST | `/order/delete` | Authenticated | Delete an order |
| POST | `/order/all-orders` | Authenticated | Retrieve admin order records |
| POST | `/order/admin/reserve-items` | Authenticated | Legacy stock-reservation endpoint; incomplete |
| POST | `/order/order-details` | Authenticated | Retrieve an admin order, user, products, and shipping-label details |
| POST | `/order/update-status` | Authenticated | Update order status/payment-related fields |
| POST | `/order/create-shipping-label` | Public at route level | Create a shipping-label record |
| POST | `/order/get-label` | Public at route level | Retrieve shipping-label information |
| POST | `/order/create-online-order` | Public at route level | Create online-order records |
| POST | `/order/checkout/reservations` | Authenticated | Reserve stock using `Idempotency-Key` and an `items` array |
| POST | `/order/checkout/reservations/:idempotencyKey/confirm` | Authenticated | Confirm a reservation |
| POST | `/order/checkout/reservations/:idempotencyKey/release` | Authenticated | Release a reservation |

### 4.9 Razorpay — `/payments`

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/payments/create-order` | Public at route level | Create a Razorpay order/payment record |
| POST | `/payments/verify` | Authenticated | Verify the Razorpay payment signature and create order records |

### 4.10 File upload — `/file`

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/file/upload` | Public at route level | Upload a single image through the existing upload middleware/controller |

“Public at route level” means that no authentication middleware is attached in the router. It does not imply that the operation is safe to expose publicly; authorization should be reviewed before deployment.

## 5. Data model overview

- **Customer (`Customers`):** account identity, password, role/status, verification state, refresh token, recovery OTP state, and numeric user/cart/address IDs.
- **Product (`Product`):** product details, category/subcategory numeric IDs, product ID, stock/reserved quantities, price/discount, publication flag, and image URLs.
- **Category (`Category`) / Subcategory (`subCategory`):** catalog grouping and parent-category association.
- **Cart (`carts`):** user-owned cart with item IDs, product IDs, quantities, saved prices, and discounts.
- **Address (`address`):** address information, numeric address ID, user ID, and enabled/disabled status.
- **User order (`userOrders`):** user, order number/ID, purchased item snapshots, payment state, delivery address ID, and total.
- **Admin order (`AdminOrders`):** operational order view, items, shipping address snapshot, payment state, and fulfillment status.
- **Payment (`Payment`):** Razorpay order/payment identifiers, amount, user, address, and payment status.
- **Checkout reservation (`CheckoutReservation`):** idempotency key, payload hash, user, reserved product quantities, lifecycle status, and expiry.
- **Product import job (`ProductImportJob`):** queued workbook and progress/report state for asynchronous imports.
- **Shipping label (`ShippingLabel`):** shipping information associated with an order.
- **Counter (`Counter`):** numeric IDs used by selected legacy model/controller flows.

Several models use numeric identifiers and separate user/admin order records. Existing consumers should preserve these formats until a migration is planned.

## 6. Important implementation details

### Authentication and roles

- Protected routes expect `Authorization: Bearer <JWT>`.
- The auth middleware verifies the token with `JWT_SECRET`, loads the user, and attaches it to `req.user`.
- Selected product management routes apply an additional admin check for `role === "ADMIN"`.
- Admin authorization is not consistently applied across catalog, order, upload, and payment routes; see [known gaps](#10-known-gaps-and-production-readiness).

### Product validation and creation

Normal product creation and product import share validation/reference logic in `services/product.service.js`. Product references are checked against category and subcategory data, and duplicate product checks are based on name within the relevant category/subcategory.

### Bulk product import

- Workbook columns: `name`, `description`, `categoryId`, `subCategoryId`, `unit`, `stock`, `price`, `discount`, `more_details`, and `imageFileNames`.
- Template workbook includes product instructions and reference data. Category and parent-qualified subcategory names can be resolved to IDs.
- Validation reports valid, skipped, and failed rows without creating products or uploading images.
- Final import revalidates the workbook. Duplicates are skipped rather than updated; failures are reported per row and may produce HTTP `207`.
- Current constraints: 5 MB workbook, 500 non-empty product rows, 10 images per product, and 10 MB per image.
- Import images are resolved from Google Drive's `category/subcategory/product/image` folder hierarchy, then uploaded using Cloudinary; stored product images are Cloudinary HTTPS URLs.
- The asynchronous path stores workbook data in MongoDB, queues a BullMQ job in Redis, and is processed by `workers/productImport.worker.js`. The current deployment guidance calls for one worker replica because product IDs are allocated sequentially.

### Checkout reservation implementation

The new reservation service currently:

1. Reads `Idempotency-Key` and the authenticated user's ID.
2. Validates and combines repeated product IDs in the `items` payload (`[{ "productId": 123, "quantity": 2 }]`).
3. Hashes the user and normalized item payload so a repeated key with different input can be rejected.
4. Decrements product `stock` and increments `reserved` using conditional MongoDB updates that require sufficient stock.
5. On explicit confirmation, reduces the reserved count. On explicit release, restores stock and reduces reserved count.
6. Uses a default 15-minute expiry and a MongoDB TTL index on the reservation document.

This is a first implementation slice, not a complete checkout workflow. It is not yet connected to the COD, Stripe, or Razorpay order/payment callbacks. Expired reservation documents are removed by MongoDB TTL, but there is currently no worker that releases the associated product stock on expiry. Confirmation/release across multiple products is not transactional. See the production-readiness checklist below.

## 7. Local setup and operation

### Requirements

- Node.js compatible with the installed dependencies.
- MongoDB.
- Redis only for asynchronous product-import jobs.
- Optional service credentials for email, payment, image, and Google Drive integrations.

### Install and configure

```powershell
npm install
```

Create `.env` with the required variable names listed below and your own local values, or copy `example.env` only after it has been sanitized to contain placeholders. **Do not copy the current checked-in `example.env` as-is:** it appears to contain Google service-account credential material. Never commit credentials or private keys.

Common settings include:

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port; defaults to `3000` |
| `CORS_ORIGIN` | Comma-separated allowed browser origins |
| `FRONTEND_URL` | Stripe Checkout success/cancel URL base |
| `MONGODB_URI` | MongoDB connection |
| `JWT_SECRET` | JWT signing/verification secret |
| `SECRET_KEY_ACCESS_TOKEN` | Access-token signing configuration used by account flows |
| `SECRET_KEY_REFRESH_TOKEN` | Refresh-token signing configuration used by account flows |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Razorpay integration |
| `STRIPE_SECRET_KEY`, `STRIPE_ENPOINT_WEBHOOK_SECRET_KEY` | Stripe API/webhook configuration; retain the current variable spelling unless code is updated |
| `RESEND_API` | Email provider configuration |
| `CLODINARY_CLOUD_NAME`, `CLODINARY_API_KEY`, `CLODINARY_API_SECRET_KEY` | Cloudinary integration; retain current variable spelling unless code is updated |
| `GOOGLE_DRIVE_FOLDER_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY` | Google Drive product-image import |
| `REDIS_URL` | Required by the asynchronous product-import queue/worker |
| `CHECKOUT_RESERVATION_TTL_MINUTES` | Optional reservation TTL override; defaults to 15 |

### Run the API and worker

```powershell
npm run dev
```

The API health endpoint is `http://localhost:3000/healthz` unless `PORT` is changed.

For asynchronous imports, configure Redis and start a separate worker process:

```powershell
npm run worker:product-import
```

The worker also requires the MongoDB and external-service configuration used by the API.

### Test

```powershell
npm test
```

The test suite uses `node --test`; existing tests primarily cover product import, workbook validation/template behavior, image lookup, product validation, and checkout-reservation payload normalization. They do not replace integration tests against MongoDB, Redis, Stripe, Razorpay, Google Drive, or Cloudinary.

## 8. Security and operational configuration

- Keep all API and service credentials in environment variables or a managed secret store.
- Use strong, distinct JWT secrets in production.
- Restrict `CORS_ORIGIN` to the deployed frontend origin(s).
- Configure production database and Redis access controls, backups, and monitoring.
- Protect upload endpoints with authentication/authorization and enforce request-size/type limits.
- Configure and verify payment webhook signatures before trusting callback payloads.
- Run the product-import worker as a persistent process and monitor failed jobs.
- Do not enable public mutation routes in production without explicit authorization checks.

## 9. Project layout

```text
config/        Database, email, and payment-provider configuration
controllers/   Express request handlers
middleware/    Authentication, admin checks, and upload handling
models/        Mongoose schemas and persistence models
route/         HTTP route definitions and middleware bindings
services/      Product validation, imports, Drive access, queue, and reservation logic
templates/     Product-import workbook template
tests/         Node test-runner tests
utils/         Token, email template, image upload, and workbook helpers
workers/       Asynchronous product-import worker
index.js       Express application setup and server startup
```

## 10. Known gaps and production readiness

The following are important gaps in the current code, not features that this document considers complete:

1. **Reservation lifecycle:** reservation APIs are not wired into order/payment creation, payment success/failure, cancellation, or refund flows. There is no expiry worker to restore stock after TTL expiry. Use is not safe for production checkout until this lifecycle is implemented and tested.
2. **Reservation consistency:** MongoDB transactions are not used across reservation records and product updates. Confirm/release operations update multiple product documents independently, so a mid-operation failure can leave partial state.
3. **Reservation idempotency concurrency:** simultaneous first requests using the same idempotency key can race during unique record creation; duplicate-key conflicts are not explicitly reconciled into the original reservation response.
4. **Existing order/payment paths:** the repository contains multiple overlapping Stripe, Razorpay, COD, and online-order flows. Their request shapes and persistence behavior are not unified. Validate each end-to-end before enabling it.
5. **Webhook verification:** the Stripe webhook route currently consumes the request body directly; signature verification must be added and verified using the provider's raw-body/signature requirements.
6. **Route authorization:** several catalog mutations, uploads, order administration, shipping-label, payment initiation, and online-order endpoints have no route-level authentication or admin guard. Authentication alone on some admin operations does not establish admin role.
7. **Legacy stock endpoint:** `/order/admin/reserve-items` contains incomplete code and should not be used as a stock-reservation implementation.
8. **Payment creation path:** the Razorpay `create-order` route is public at the route level, and the controller has a user-ID reference that should be verified/fixed before relying on its success response.
9. **Order ownership and status transitions:** review all order-detail, delete, status-update, and address lookups to ensure they enforce the intended user/admin ownership and valid state transitions.
10. **Automated coverage:** current unit tests do not establish safe concurrent checkout, payment retry behavior, expiry cleanup, integration correctness, or route-level authorization.
11. **Operational deployment:** production availability depends on environment-specific configuration, MongoDB/Redis availability, worker operation, and external provider setup; the codebase alone does not establish those deployment guarantees.
12. **Performance work:** a reported product-import duration of about 5.28 seconds is recorded in `IMPLEMENTATION_PLAN.md`, but it is not a measured reproducible benchmark or a before/after optimization result. Other slow endpoints have not been ranked from observed timings in this repository.
13. **Frontend:** the frontend application is not in this workspace; frontend route/design changes cannot be implemented or verified from this backend repository.

### Recommended order to reach a production-ready backend

1. Audit route authorization and user/order ownership; add role checks to all administrative mutations.
2. Define one checkout contract and consolidate legacy checkout/payment flows.
3. Implement reservation creation, order persistence, payment confirmation, cancellation, and expiry cleanup with recoverable consistency guarantees.
4. Verify Stripe and Razorpay callbacks cryptographically and make payment/order handling idempotent.
5. Add MongoDB/Redis/provider integration tests and concurrent stock-reservation tests.
6. Measure API latency with reproducible endpoint timings, then optimize the highest-impact bottlenecks.
7. Add API contract documentation and deployment/monitoring procedures for the API and worker.

## 11. Related repository documents

- [README.md](./README.md) — setup and bulk product-import usage.
- [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) — project goals, design gates, performance plan, and proposed backend feature scope.
