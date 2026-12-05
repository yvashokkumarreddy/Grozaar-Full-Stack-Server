import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import express from "express";
import { once } from "node:events";
import {
  importProductWorkbook,
  ProductImportError,
  resolveProductSelection,
  validateProductWorkbook,
} from "../services/productImport.service.js";
import { PRODUCT_IMPORT_HEADERS } from "../services/productImport.constants.js";
import { createProductRecord, ProductValidationError } from "../services/product.service.js";
import { MAX_IMAGE_FILE_SIZE, MAX_IMPORT_FILE_SIZE, MAX_IMPORT_ROWS } from "../services/productImport.constants.js";
import { resolveDriveImage } from "../services/googleDrive.service.js";
import { uploadProductWorkbook } from "../middleware/productImportUpload.js";
import { createProductImportTemplate } from "../utils/productImportTemplate.js";
import {
  CheckoutReservationError,
  getCheckoutPayloadHash,
  normalizeCheckoutItems,
} from "../services/checkoutReservation.service.js";

const validRow = {
  name: "Fuji Apple",
  description: "Fresh apples",
  categoryId: 2,
  subCategoryId: 7,
  unit: "kg",
  stock: 12,
  price: 5.5,
  discount: 0.5,
  more_details: '{"origin":"Example"}',
  imageFileNames: '["apple.png"]',
};

async function workbookBuffer(rows, headers = PRODUCT_IMPORT_HEADERS) {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("Products");
  worksheet.addRow(headers);
  for (const row of rows) {
    worksheet.addRow(headers.map((header) => row[header]));
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

const driveImageContext = {
  categoryName: "Atta, Rice & Dal",
  subCategoryName: "atta",
  productName: "Pro Nature Whole Wheat Organic Atta",
};

function createHierarchicalDrive(imageFiles, imageData) {
  const childrenByFolder = {
    root: [
      {
        id: "category-folder",
        name: driveImageContext.categoryName,
        mimeType: "application/vnd.google-apps.folder",
      },
    ],
    "category-folder": [
      {
        id: "subcategory-folder",
        name: driveImageContext.subCategoryName,
        mimeType: "application/vnd.google-apps.folder",
      },
    ],
    "subcategory-folder": [
      {
        id: "product-folder",
        name: driveImageContext.productName,
        mimeType: "application/vnd.google-apps.folder",
      },
    ],
    "product-folder": imageFiles,
  };
  return {
    files: {
      list: async ({ q }) => {
        const parentId = q.match(/^'([^']+)' in parents/)[1];
        const name = q.match(/and name = '([^']+)'/)[1];
        return {
          data: {
            files: (childrenByFolder[parentId] || []).filter((file) => file.name === name),
          },
        };
      },
      get: async () => ({ data: [imageData] }),
    },
  };
}

function createDependencies({ duplicates = [], missingImages = [], badRelationship = false } = {}) {
  const createdProducts = [];
  const duplicateKeys = new Set(duplicates.map((name) => name.toLowerCase()));
  return {
    createdProducts,
    ensureDriveConfigured: async () => {},
    findProductReferences: async (categoryId, subCategoryId) => {
      if (badRelationship) {
        throw new ProductValidationError(
          `Subcategory ${subCategoryId} does not belong to category ${categoryId}.`
        );
      }
      return {
        category: { _id: "category-object-id", name: "Produce" },
        subCategory: { _id: "subcategory-object-id", name: "Apples", categoryId },
      };
    },
    findDuplicateProduct: async (name) => duplicateKeys.has(name.toLowerCase()),
    resolveDriveImage: async (fileName) => {
      if (missingImages.includes(fileName)) {
        const error = new Error(`Image "${fileName}" was not found in the Drive folder.`);
        error.code = "DRIVE_IMAGE_ERROR";
        throw error;
      }
      return {
        originalname: fileName,
        mimetype: "image/png",
        size: 12,
        buffer: Buffer.from("image"),
      };
    },
    uploadImage: async (image) => ({
      secure_url: `https://res.cloudinary.example/${encodeURIComponent(image.originalname)}`,
    }),
    createProduct: async (product) => {
      const saved = { ...product, productId: createdProducts.length + 1 };
      createdProducts.push(saved);
      return saved;
    },
  };
}

test("imports a valid product and stores the uploaded HTTPS image URL", async () => {
  const dependencies = createDependencies();
  const progress = [];
  const report = await importProductWorkbook(
    await workbookBuffer([validRow]),
    dependencies,
    { onProgress: async (update) => progress.push(update) }
  );

  assert.equal(report.success, true);
  assert.equal(report.createdCount, 1);
  assert.deepEqual(report.created.map(({ rowNumber }) => rowNumber), [2]);
  assert.deepEqual(dependencies.createdProducts[0].image, [
    "https://res.cloudinary.example/apple.png",
  ]);
  assert.deepEqual(dependencies.createdProducts[0].more_details, { origin: "Example" });
  assert.equal(progress[0].processedRows, 0);
  assert.equal(progress[0].totalRows, 1);
  assert.equal(progress[progress.length - 1].processedRows, 1);
  assert.equal(progress[progress.length - 1].createdCount, 1);
});

test("imports independent rows concurrently but creates products in a safe sequence", async () => {
  const dependencies = createDependencies();
  let activeImageLookups = 0;
  let maxActiveImageLookups = 0;
  let activeCreates = 0;
  let maxActiveCreates = 0;
  let nextProductId = 0;
  dependencies.resolveDriveImage = async (fileName) => {
    activeImageLookups += 1;
    maxActiveImageLookups = Math.max(maxActiveImageLookups, activeImageLookups);
    await new Promise((resolve) => setTimeout(resolve, 10));
    activeImageLookups -= 1;
    return { originalname: fileName };
  };
  dependencies.createProduct = async (product) => {
    activeCreates += 1;
    maxActiveCreates = Math.max(maxActiveCreates, activeCreates);
    await new Promise((resolve) => setTimeout(resolve, 1));
    activeCreates -= 1;
    nextProductId += 1;
    const saved = { ...product, productId: nextProductId };
    dependencies.createdProducts.push(saved);
    return saved;
  };
  const rows = Array.from({ length: 12 }, (_, index) => ({
    ...validRow,
    name: `Product ${index + 1}`,
  }));

  const report = await importProductWorkbook(await workbookBuffer(rows), dependencies);

  assert.equal(report.createdCount, rows.length);
  assert.ok(maxActiveImageLookups > 1);
  assert.ok(maxActiveImageLookups <= 5);
  assert.equal(maxActiveCreates, 1);
  assert.deepEqual(report.created.map(({ rowNumber }) => rowNumber), rows.map((_, index) => index + 2));
});

test("validates a workbook without uploading images or creating products", async () => {
  const dependencies = createDependencies();
  let uploadCount = 0;
  let resolvedImageLocation;
  const resolveImage = dependencies.resolveDriveImage;
  dependencies.resolveDriveImage = async (fileName, imageLocation) => {
    resolvedImageLocation = imageLocation;
    return resolveImage(fileName);
  };
  dependencies.uploadImage = async () => {
    uploadCount += 1;
    return { secure_url: "https://res.cloudinary.example/apple.png" };
  };
  const report = await validateProductWorkbook(await workbookBuffer([validRow]), dependencies);

  assert.equal(report.success, true);
  assert.equal(report.validCount, 1);
  assert.deepEqual(report.valid.map(({ rowNumber }) => rowNumber), [2]);
  assert.equal(uploadCount, 0);
  assert.equal(dependencies.createdProducts.length, 0);
  assert.deepEqual(resolvedImageLocation, {
    categoryName: "Produce",
    subCategoryName: "Apples",
    productName: validRow.name,
  });
});

test("validates independent rows concurrently with a bounded image lookup count", async () => {
  const dependencies = createDependencies();
  let activeLookups = 0;
  let maxActiveLookups = 0;
  dependencies.resolveDriveImage = async () => {
    activeLookups += 1;
    maxActiveLookups = Math.max(maxActiveLookups, activeLookups);
    await new Promise((resolve) => setTimeout(resolve, 10));
    activeLookups -= 1;
    return { buffer: Buffer.from("image") };
  };
  const rows = Array.from({ length: 12 }, (_, index) => ({
    ...validRow,
    name: `Product ${index + 1}`,
  }));

  const report = await validateProductWorkbook(await workbookBuffer(rows), dependencies);

  assert.equal(report.validCount, rows.length);
  assert.ok(maxActiveLookups > 1);
  assert.ok(maxActiveLookups <= 10);
  assert.deepEqual(report.valid.map(({ rowNumber }) => rowNumber), rows.map((_, index) => index + 2));
});

test("validation tries a later duplicate row when the earlier row's image fails", async () => {
  const dependencies = createDependencies({ missingImages: ["missing.png"] });
  const report = await validateProductWorkbook(
    await workbookBuffer([
      { ...validRow, imageFileNames: '["missing.png"]' },
      validRow,
    ]),
    dependencies
  );

  assert.equal(report.failedCount, 1);
  assert.equal(report.failed[0].rowNumber, 2);
  assert.equal(report.validCount, 1);
  assert.equal(report.valid[0].rowNumber, 3);
  assert.equal(report.skippedCount, 0);
});

test("validation reports existing and in-workbook duplicates as skipped", async () => {
  const dependencies = createDependencies({ duplicates: ["fuji apple"] });
  const report = await validateProductWorkbook(await workbookBuffer([validRow]), dependencies);
  assert.equal(report.skippedCount, 1);
  assert.equal(report.skipped[0].rowNumber, 2);
  assert.equal(report.validCount, 0);

  const duplicateRows = await validateProductWorkbook(
    await workbookBuffer([validRow, validRow]),
    createDependencies()
  );
  assert.equal(duplicateRows.validCount, 1);
  assert.equal(duplicateRows.skippedCount, 1);
  assert.equal(duplicateRows.skipped[0].rowNumber, 3);
});

test("validation reports row errors and partial readiness without creating products", async () => {
  const missingImageRow = {
    ...validRow,
    name: "Missing Image Product",
    imageFileNames: '["missing.png"]',
  };
  const dependencies = createDependencies({ missingImages: ["missing.png"] });
  const report = await validateProductWorkbook(
    await workbookBuffer([validRow, missingImageRow]),
    dependencies
  );

  assert.equal(report.success, false);
  assert.equal(report.validCount, 1);
  assert.equal(report.failedCount, 1);
  assert.equal(report.failed[0].rowNumber, 3);
  assert.equal(dependencies.createdProducts.length, 0);
});

test("resolves category and parent-qualified subcategory names to database IDs", async () => {
  const categories = [{ categoryId: 2, name: "Produce" }];
  const subCategories = [{ subCategoryId: 7, name: "Apples", categoryId: 2 }];
  const result = await resolveProductSelection("Produce", "Apples (Produce)", {
    CategoryModel: { find: () => ({ lean: async () => categories }) },
    SubCategoryModel: { find: () => ({ lean: async () => subCategories }) },
  });

  assert.deepEqual(result, { categoryId: 2, subCategoryId: 7 });
});

test("imports rows using category and parent-qualified subcategory names", async () => {
  const dependencies = createDependencies();
  dependencies.resolveProductSelection = (categoryName, subCategoryLabel) =>
    resolveProductSelection(categoryName, subCategoryLabel, {
      CategoryModel: { find: () => ({ lean: async () => [{ categoryId: 2, name: "Produce" }] }) },
      SubCategoryModel: {
        find: () => ({
          lean: async () => [{ subCategoryId: 7, name: "Apples", categoryId: 2 }],
        }),
      },
    });
  const row = { ...validRow, categoryId: "Produce", subCategoryId: "Apples (Produce)" };
  const report = await importProductWorkbook(await workbookBuffer([row]), dependencies);

  assert.equal(report.createdCount, 1);
  assert.equal(dependencies.createdProducts[0].categoryId, 2);
  assert.equal(dependencies.createdProducts[0].subCategoryId, 7);
});

test("rejects ambiguous category names and unmatched parent-qualified subcategories", async () => {
  const categories = [
    { categoryId: 2, name: "Produce" },
    { categoryId: 3, name: "Produce" },
  ];
  const models = {
    CategoryModel: { find: () => ({ lean: async () => categories }) },
    SubCategoryModel: { find: () => ({ lean: async () => [] }) },
  };
  await assert.rejects(
    resolveProductSelection("Produce", "Apples (Produce)", models),
    /Category name "Produce" is ambiguous/
  );
  await assert.rejects(
    resolveProductSelection("Produce", "Apples (Bakery)", {
      ...models,
      CategoryModel: { find: () => ({ lean: async () => [categories[0]] }) },
    }),
    /was not found under category "Produce"/
  );
});

test("normal product creation uses the same validated creation path as imports", async () => {
  const category = { _id: "category-object-id" };
  const subCategory = { _id: "subcategory-object-id", categoryId: validRow.categoryId };
  let created;
  const query = (value) => ({
    lean: async () => value,
    collation() { return this; },
    sort() { return this; },
    select() { return this; },
  });
  const productModel = {
    findOne(filter) {
      return filter.name ? query(null) : query({ productId: 18 });
    },
    create: async (value) => {
      created = value;
      return value;
    },
  };

  const product = await createProductRecord(
    {
      ...validRow,
      image: ["https://images.example/apple.png"],
      more_details: { origin: "Example" },
    },
    {
      ProductModel: productModel,
      CategoryModel: { findOne: () => query(category) },
      SubCategoryModel: { findOne: () => query(subCategory) },
    }
  );

  assert.equal(product.productId, 19);
  assert.deepEqual(product.category, [category._id]);
  assert.deepEqual(product.subCategory, [subCategory._id]);
  assert.equal(created.price, validRow.price);
});

test("rejects malformed workbooks and reports invalid row fields", async () => {
  await assert.rejects(
    importProductWorkbook(Buffer.from("not an xlsx")),
    ProductImportError
  );

  const invalidHeaders = PRODUCT_IMPORT_HEADERS.filter((header) => header !== "price");
  await assert.rejects(
    importProductWorkbook(await workbookBuffer([validRow], invalidHeaders), createDependencies()),
    /missing required columns: price/
  );

  const invalidRow = { ...validRow, price: "not-a-number" };
  const report = await importProductWorkbook(
    await workbookBuffer([invalidRow]),
    createDependencies()
  );
  assert.equal(report.failedCount, 1);
  assert.equal(report.failed[0].rowNumber, 2);
  assert.match(report.failed[0].reason, /price must be a valid number/);

  const invalidRows = [
    { ...validRow, stock: -1, expected: /Stock must be a non-negative number/ },
    { ...validRow, price: 0, expected: /Price must be a number greater than zero/ },
    { ...validRow, discount: 6, expected: /Discount cannot be greater than price/ },
    { ...validRow, more_details: "[]", expected: /more_details must be a JSON object/ },
  ];
  for (const { expected, ...row } of invalidRows) {
    const invalidReport = await importProductWorkbook(
      await workbookBuffer([row]),
      createDependencies()
    );
    assert.equal(invalidReport.failedCount, 1);
    assert.match(invalidReport.failed[0].reason, expected);
  }
});

test("enforces workbook file-size and row-count limits", async () => {
  const oversized = Buffer.alloc(MAX_IMPORT_FILE_SIZE + 1);
  await assert.rejects(
    importProductWorkbook(oversized),
    (error) => error instanceof ProductImportError && error.statusCode === 413
  );

  const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, index) => ({
    ...validRow,
    name: `Product ${index + 1}`,
  }));
  await assert.rejects(
    importProductWorkbook(await workbookBuffer(rows), createDependencies()),
    new RegExp(`limit is ${MAX_IMPORT_ROWS}`)
  );
});

test("upload middleware returns clear errors for wrong file types and oversized workbooks", async () => {
  const app = express();
  app.post("/import", uploadProductWorkbook, (req, res) => res.sendStatus(204));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}/import`;

  try {
    const invalidType = new FormData();
    invalidType.append("file", new Blob(["not xlsx"], { type: "text/plain" }), "products.txt");
    const invalidResponse = await fetch(url, { method: "POST", body: invalidType });
    assert.equal(invalidResponse.status, 400);
    assert.match((await invalidResponse.json()).message, /\.xlsx/);

    const oversizedWorkbook = new FormData();
    oversizedWorkbook.append(
      "file",
      new Blob([Buffer.alloc(MAX_IMPORT_FILE_SIZE + 1)], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
      "products.xlsx"
    );
    const oversizedResponse = await fetch(url, { method: "POST", body: oversizedWorkbook });
    assert.equal(oversizedResponse.status, 413);
    assert.match((await oversizedResponse.json()).message, /size limit/);
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("rejects a subcategory that does not belong to the selected category", async () => {
  const report = await importProductWorkbook(
    await workbookBuffer([validRow]),
    createDependencies({ badRelationship: true })
  );

  assert.equal(report.createdCount, 0);
  assert.equal(report.failedCount, 1);
  assert.match(report.failed[0].reason, /does not belong to category/);
});

test("reports missing Drive images as row failures", async () => {
  const report = await importProductWorkbook(
    await workbookBuffer([validRow]),
    createDependencies({ missingImages: ["apple.png"] })
  );

  assert.equal(report.failedCount, 1);
  assert.match(report.failed[0].reason, /was not found in the Drive folder/);
});

test("skips duplicate products without uploading images", async () => {
  const dependencies = createDependencies({ duplicates: ["fuji apple"] });
  let uploadCount = 0;
  dependencies.uploadImage = async () => {
    uploadCount += 1;
    return { secure_url: "https://res.cloudinary.example/apple.png" };
  };

  const report = await importProductWorkbook(await workbookBuffer([validRow]), dependencies);

  assert.equal(report.success, true);
  assert.equal(report.skippedCount, 1);
  assert.equal(report.skipped[0].rowNumber, 2);
  assert.equal(uploadCount, 0);
  assert.equal(dependencies.createdProducts.length, 0);
});

test("logs image storage errors while keeping provider details out of the import report", async () => {
  const dependencies = createDependencies();
  dependencies.uploadImage = async () => {
    const error = new Error("Invalid API key");
    error.http_code = 401;
    throw error;
  };
  const loggedErrors = [];
  const originalConsoleError = console.error;
  console.error = (...args) => loggedErrors.push(args);

  let report;
  try {
    report = await importProductWorkbook(await workbookBuffer([validRow]), dependencies);
  } finally {
    console.error = originalConsoleError;
  }

  assert.equal(report.failedCount, 1);
  assert.match(report.failed[0].reason, /could not be uploaded to image storage/);
  assert.equal(loggedErrors.length, 1);
  assert.match(loggedErrors[0][0], /apple\.png/);
  assert.equal(loggedErrors[0][1].message, "Invalid API key");
  assert.equal(loggedErrors[0][1].http_code, 401);
});

test("reports partial success and never marks failed rows as successful", async () => {
  const secondRow = { ...validRow, name: "Missing Image Product", imageFileNames: '["missing.png"]' };
  const dependencies = createDependencies({ missingImages: ["missing.png"] });
  const report = await importProductWorkbook(
    await workbookBuffer([validRow, secondRow]),
    dependencies
  );

  assert.equal(report.success, false);
  assert.equal(report.createdCount, 1);
  assert.equal(report.failedCount, 1);
  assert.equal(report.failed[0].rowNumber, 3);
});

test("downloads a template with name dropdowns and ID reference data", async () => {
  const buffer = await createProductImportTemplate({
    categories: [{ categoryId: 2, name: "Produce" }],
    subCategories: [{ subCategoryId: 7, name: "Apples", categoryId: 2 }],
  });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const products = workbook.getWorksheet("Products");
  assert.deepEqual(products.getRow(1).values.slice(1), PRODUCT_IMPORT_HEADERS);
  assert.deepEqual(products.getCell("C2").dataValidation.formulae, ["CategoryNames"]);
  assert.deepEqual(products.getCell("D2").dataValidation.formulae, ["SubcategoryLabels"]);
  assert.deepEqual(
    workbook.getWorksheet("ReferenceData").getRow(2).values.slice(1, 3),
    ["Produce", 2]
  );
  assert.deepEqual(
    workbook.getWorksheet("ReferenceData").getRow(2).values.slice(4, 9),
    ["Apples (Produce)", "Apples", "Produce", 7, 2]
  );
  assert.ok(workbook.definedNames.model.some(({ name }) => name === "CategoryNames"));
  assert.ok(workbook.definedNames.model.some(({ name }) => name === "SubcategoryLabels"));
  assert.ok(workbook.getWorksheet("Instructions"));
});

test("resolves Drive images through category, subcategory, and product folders", async () => {
  const imageData = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
  const image = {
    id: "image-id",
    name: "28587b.jpg",
    mimeType: "image/jpeg",
    size: String(imageData.length),
  };
  const drive = createHierarchicalDrive([image], imageData);
  const resolverOptions = { folderId: "root", ...driveImageContext };
  const resolved = await resolveDriveImage("28587b.jpg", { drive, ...resolverOptions });
  assert.equal(resolved.originalname, "28587b.jpg");
  assert.deepEqual(resolved.buffer, imageData);
  const ambiguousDrive = createHierarchicalDrive(
    [
      image,
      { ...image, id: "duplicate-image" },
    ],
    imageData
  );
  await assert.rejects(
    resolveDriveImage("28587b.jpg", { drive: ambiguousDrive, ...resolverOptions }),
    /ambiguous/
  );

  const missingDrive = createHierarchicalDrive([], imageData);
  await assert.rejects(
    resolveDriveImage("missing.png", { drive: missingDrive, ...resolverOptions }),
    /was not found in product folder/
  );
});

test("rejects unsupported and oversized Drive images before downloading them", async () => {
  let downloadCalled = false;
  const driveWithMetadata = (file) => {
    const drive = createHierarchicalDrive([file], Buffer.alloc(0));
    drive.files.get = async () => {
      downloadCalled = true;
      return { data: [] };
    };
    return drive;
  };

  await assert.rejects(
    resolveDriveImage(
      "document.png",
      {
        drive: driveWithMetadata({ id: "doc", name: "document.png", mimeType: "application/pdf", size: "20" }),
        folderId: "root",
        ...driveImageContext,
      }
    ),
    /unsupported image type/
  );
  await assert.rejects(
    resolveDriveImage(
      "large.png",
      {
        drive: driveWithMetadata({
          id: "large",
          name: "large.png",
          mimeType: "image/png",
          size: String(MAX_IMAGE_FILE_SIZE + 1),
        }),
        folderId: "root",
        ...driveImageContext,
      }
    ),
    /size limit/
  );
  assert.equal(downloadCalled, false);
});

test("checkout reservation normalizes duplicate items and produces a stable payload hash", () => {
  const items = normalizeCheckoutItems([
    { productId: "3", quantity: "2" },
    { productId: 3, quantity: 1 },
  ]);

  assert.deepEqual(items, [{ productId: 3, quantity: 3 }]);
  assert.equal(
    getCheckoutPayloadHash({ items, userId: 42 }),
    getCheckoutPayloadHash({ userId: 42, items })
  );
});

test("checkout reservation rejects missing or invalid item data", () => {
  assert.throws(
    () => normalizeCheckoutItems([]),
    (error) =>
      error instanceof CheckoutReservationError &&
      error.statusCode === 400 &&
      /At least one/.test(error.message)
  );
  assert.throws(
    () => normalizeCheckoutItems([{ productId: 1, quantity: 0 }]),
    (error) =>
      error instanceof CheckoutReservationError &&
      error.statusCode === 400 &&
      /positive/.test(error.message)
  );
});
