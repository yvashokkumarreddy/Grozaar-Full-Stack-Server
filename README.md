GroZaar Backend

GroZaar is a full-featured backend API for a modern grocery e-commerce platform. It provides endpoints for user authentication, product and category management, orders, and real-time updates for the frontend application.

Table of Contents

Features

Tech Stack

Installation

Environment Variables

Running the Project

API Endpoints

Contributing

License

Features

User authentication with secure password hashing

CRUD operations for products, categories, and subcategories

Order placement and management

Integration with payment gateways

Real-time updates for stock and order status

Email and notification support for order confirmations

Compatible with GroZaar frontend application

Tech Stack

Node.js – Runtime environment

Express.js – Backend framework

MongoDB – Database

Mongoose – MongoDB ODM

Axios – HTTP client

Nodemailer – Email notifications

JWT – Authentication

Vercel / Render – Deployment

Installation

Install dependencies from the repository directory:

```powershell
npm install
Copy-Item example.env .env
```

Environment Variables

Edit `.env` in the project root. The example uses a local MongoDB instance:

```env
PORT=3000
CORS_ORIGIN=https://localhost:5134
MONGODB_URI=mongodb://127.0.0.1:27017/grozaar
JWT_SECRET=<a-long-random-secret>
SECRET_KEY_ACCESS_TOKEN=<a-long-random-secret>
SECRET_KEY_REFRESH_TOKEN=<a-long-random-secret>
```

Start MongoDB locally, or replace `MONGODB_URI` with your own MongoDB connection string. Set `CORS_ORIGIN` to the frontend's origin; multiple origins can be comma-separated. The payment, email, and image-upload credentials in `example.env` are only needed when using those integrations.

Running the Project

Start the API in development mode:

```powershell
npm run dev
```

The API listens on `http://localhost:3000` by default (or the configured `PORT`). Check that it is running at `http://localhost:3000/healthz`.

For production, set `NODE_ENV=production` and provide production credentials before starting the server.

## Bulk product import

The admin-only `POST /product/import` endpoint accepts a multipart `.xlsx` file in the `file` field. Download the matching workbook from `POST /product/download-template`; it includes `Products`, `Instructions`, and `ReferenceData` sheets. The `categoryId` dropdown shows category names; the `subCategoryId` dropdown shows `Subcategory name (Parent category name)`. `ReferenceData` maps these labels to database IDs. The importer resolves the selected names to IDs and rejects a subcategory that does not belong to the selected category. Numeric IDs can also be entered if a name or label is ambiguous.

Before importing, the admin-only `POST /product/import/validate` endpoint accepts the same multipart workbook and returns row-level `valid`, `skipped`, and `failed` results. It checks database references, duplicates, and Drive image files without creating products or uploading images. The final `/product/import` request revalidates the workbook before creating products.

The product sheet uses these columns: `name`, `description`, `categoryId`, `subCategoryId`, `unit`, `stock`, `price`, `discount`, `more_details`, and `imageFileNames`. `more_details` must be a JSON object; `imageFileNames` must be a JSON array containing exact filenames in the matching Drive product folder. Images are resolved by the path `categoryName/subcategoryName/productName/imageFileName`; folder names must match the selected category, subcategory, and product names exactly. Duplicate image filenames in other product folders are allowed, but duplicate exact filenames inside one product folder are rejected. Blank discount is treated as zero. Discount is a currency amount and cannot exceed price. A duplicate is a case-insensitive product name within the same category and subcategory; duplicates are skipped, never updated.

The importer accepts `.xlsx` workbooks up to 5 MB, with at most 500 non-empty product rows, 10 images per product, and 10 MB per image. It accepts JPEG, PNG, WebP, GIF, and AVIF images. A `207` response means some rows failed; its report identifies every created, skipped, and failed row.

Configure these values in `.env` or your deployment's secret manager:

```env
GOOGLE_DRIVE_FOLDER_ID=<folder-id>
GOOGLE_SERVICE_ACCOUNT_EMAIL=<service-account-email>
GOOGLE_PRIVATE_KEY=<service-account-private-key-with-newlines-as-\n>
```

Enable the Google Drive API for the service-account project, then share the source folder with `GOOGLE_SERVICE_ACCOUNT_EMAIL` as a Viewer. The folder ID is the value after `/folders/` in its Drive URL. Store the service account private key only as a backend secret; do not commit it. The importer downloads images from Drive and uploads them through the existing Cloudinary integration, saving only Cloudinary HTTPS URLs. Configure the existing `CLODINARY_CLOUD_NAME`, `CLODINARY_API_KEY`, and `CLODINARY_API_SECRET_KEY` settings as well.

For asynchronous imports, configure `REDIS_URL` and start a separate worker with `npm run worker:product-import`. The admin endpoint `POST /product/import/jobs` responds with `202` and a `jobId`; poll `GET /product/import/jobs/:jobId` for progress and the final row report. The API stores queued workbook data in MongoDB and removes it when processing completes. Deploy the worker as a persistent Node.js service with the same MongoDB, Redis, Google Drive, and Cloudinary environment variables as the API. For now, run one worker replica because product IDs are allocated sequentially.

To run the tests, use `npm test`.

API Endpoints 
User Routes

POST /user/signup – Register new user

POST /user/login – Login user

GET /user/:id – Get user details

Category Routes

GET /category – Fetch all categories

POST /category – Add new category

Subcategory Routes

GET /subcategory – Fetch all subcategories

POST /subcategory – Add new subcategory

Product Routes

GET /product – Fetch all products

POST /product – Add new product

PUT /product/:id – Update product

DELETE /product/:id – Delete product

Order Routes

POST /order – Place new order

GET /order/:id – Get order details

PUT /order/:id – Update order status

For complete API documentation, see API Docs
 (optional)

Contributing

Contributions are welcome! Please follow these steps:

Fork the repository

Create a new branch (git checkout -b feature/YourFeature)

Commit your changes (git commit -m "Add new feature")

Push to your branch (git push origin feature/YourFeature)

Open a Pull Request

License

This project is licensed under the MIT License
