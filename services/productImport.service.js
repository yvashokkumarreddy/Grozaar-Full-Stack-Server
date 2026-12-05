import ExcelJS from "exceljs";
import CategoryModel from "../models/category.model.js";
import SubCategoryModel from "../models/subCategory.model.js";
import ProductModel from "../models/product.model.js";
import uploadImageClodinary from "../utils/uploadImageClodinary.js";
import { createProductRecord, DuplicateProductError, findDuplicateProduct, findProductReferences, ProductValidationError, validateProductInput } from "./product.service.js";
import {
  assertGoogleDriveConfigured,
  createDriveImageResolver,
  GoogleDriveConfigurationError,
} from "./googleDrive.service.js";
import { MAX_IMAGES_PER_PRODUCT, MAX_IMPORT_FILE_SIZE, MAX_IMPORT_ROWS, PRODUCT_IMPORT_HEADERS } from "./productImport.constants.js";

const VALIDATION_CONCURRENCY = 10;
const IMPORT_CONCURRENCY = 5;

export class ProductImportError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = "ProductImportError";
    this.statusCode = statusCode;
  }
}

const isCellEmpty = (value) => value === undefined || value === null ||
  (typeof value === "string" && value.trim() === "");

function assertWorkbookBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ProductImportError("Upload a non-empty .xlsx workbook.");
  }
  if (buffer.length > MAX_IMPORT_FILE_SIZE) {
    throw new ProductImportError(`Workbook exceeds the ${MAX_IMPORT_FILE_SIZE / 1024 / 1024} MB size limit.`, 413);
  }
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new ProductImportError("The uploaded file is not a valid .xlsx workbook.");
  }
}

function getHeaderMap(worksheet) {
  const headerRow = worksheet.getRow(1);
  const headers = new Map();
  for (let column = 1; column <= headerRow.cellCount; column += 1) {
    const value = headerRow.getCell(column).value;
    if (isCellEmpty(value)) continue;
    if (typeof value !== "string") {
      throw new ProductImportError(`Header in column ${column} must be text.`);
    }

    const header = value.trim();
    const key = header.toLowerCase();
    if (headers.has(key)) {
      throw new ProductImportError(`Duplicate workbook header "${header}".`);
    }
    headers.set(key, column);
  }

  const missing = PRODUCT_IMPORT_HEADERS.filter((header) => !headers.has(header.toLowerCase()));
  if (missing.length) {
    throw new ProductImportError(`Workbook is missing required columns: ${missing.join(", ")}.`);
  }
  return headers;
}

function cellText(row, headers, header, rowNumber, { required = false } = {}) {
  const value = row.getCell(headers.get(header.toLowerCase())).value;
  if (isCellEmpty(value)) {
    if (required) throw new ProductImportError(`Row ${rowNumber}: ${header} is required.`);
    return "";
  }
  if (typeof value !== "string") {
    throw new ProductImportError(`Row ${rowNumber}: ${header} must be text.`);
  }
  return value.trim();
}

function cellNumber(row, headers, header, rowNumber, { optional = false } = {}) {
  const value = row.getCell(headers.get(header.toLowerCase())).value;
  if (isCellEmpty(value) && optional) return undefined;
  if (typeof value !== "number" && typeof value !== "string") {
    throw new ProductImportError(`Row ${rowNumber}: ${header} must be a number.`);
  }
  if (typeof value === "string" && !value.trim()) {
    if (optional) return undefined;
    throw new ProductImportError(`Row ${rowNumber}: ${header} is required.`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new ProductImportError(`Row ${rowNumber}: ${header} must be a valid number.`);
  }
  return parsed;
}

function cellSelection(row, headers, header, rowNumber) {
  const value = row.getCell(headers.get(header.toLowerCase())).value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) return value.trim();
  throw new ProductImportError(
    `Row ${rowNumber}: ${header} must be selected from the dropdown or contain a valid ID.`
  );
}

function numericSelection(value) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  return undefined;
}

export async function resolveProductSelection(categorySelection, subCategorySelection, models = {}) {
  const categoryId = numericSelection(categorySelection);
  const subCategoryId = numericSelection(subCategorySelection);
  if (categoryId !== undefined && subCategoryId !== undefined) {
    return { categoryId, subCategoryId };
  }

  const Category = models.CategoryModel || CategoryModel;
  const SubCategory = models.SubCategoryModel || SubCategoryModel;
  const categoryQuery = categoryId === undefined
    ? Category.find({ name: categorySelection })
    : Category.find({ categoryId });
  const categories = await categoryQuery.lean();
  if (categories.length === 0) {
    throw new ProductValidationError(`Category "${categorySelection}" was not found.`);
  }
  if (categories.length > 1) {
    throw new ProductValidationError(`Category name "${categorySelection}" is ambiguous.`);
  }

  const category = categories[0];
  if (subCategoryId !== undefined) {
    return { categoryId: category.categoryId, subCategoryId };
  }

  const subCategories = await SubCategory.find({ categoryId: category.categoryId }).lean();
  const matchingSubCategories = subCategories.filter(
    (subCategory) => `${subCategory.name} (${category.name})` === subCategorySelection
  );
  if (matchingSubCategories.length === 0) {
    throw new ProductValidationError(
      `Subcategory "${subCategorySelection}" was not found under category "${category.name}".`
    );
  }
  if (matchingSubCategories.length > 1) {
    throw new ProductValidationError(`Subcategory selection "${subCategorySelection}" is ambiguous.`);
  }

  return {
    categoryId: category.categoryId,
    subCategoryId: matchingSubCategories[0].subCategoryId,
  };
}

async function parseRow(row, headers, rowNumber, resolveSelection) {
  const name = cellText(row, headers, "name", rowNumber, { required: true });
  const description = cellText(row, headers, "description", rowNumber, { required: true });
  const categorySelection = cellSelection(row, headers, "categoryId", rowNumber);
  const subCategorySelection = cellSelection(row, headers, "subCategoryId", rowNumber);
  const { categoryId, subCategoryId } = await resolveSelection(
    categorySelection,
    subCategorySelection
  );
  const unit = cellText(row, headers, "unit", rowNumber, { required: true });
  const stock = cellNumber(row, headers, "stock", rowNumber);
  const price = cellNumber(row, headers, "price", rowNumber);
  const discount = cellNumber(row, headers, "discount", rowNumber, { optional: true });
  const moreDetailsText = cellText(row, headers, "more_details", rowNumber);
  const imageFileNamesText = cellText(row, headers, "imageFileNames", rowNumber, { required: true });

  let moreDetails = {};
  if (moreDetailsText) {
    try {
      moreDetails = JSON.parse(moreDetailsText);
    } catch {
      throw new ProductImportError(`Row ${rowNumber}: more_details must contain valid JSON.`);
    }
  }
  if (typeof moreDetails !== "object" || moreDetails === null || Array.isArray(moreDetails)) {
    throw new ProductImportError(`Row ${rowNumber}: more_details must be a JSON object.`);
  }

  let imageFileNames;
  try {
    imageFileNames = JSON.parse(imageFileNamesText);
  } catch {
    throw new ProductImportError(`Row ${rowNumber}: imageFileNames must be a JSON array of exact filenames.`);
  }
  if (
    !Array.isArray(imageFileNames) ||
    imageFileNames.length === 0 ||
    imageFileNames.some((fileName) => typeof fileName !== "string" || !fileName || fileName.trim() !== fileName)
  ) {
    throw new ProductImportError(`Row ${rowNumber}: imageFileNames must be a non-empty JSON array of exact filenames.`);
  }
  if (imageFileNames.length > MAX_IMAGES_PER_PRODUCT) {
    throw new ProductImportError(`Row ${rowNumber}: no more than ${MAX_IMAGES_PER_PRODUCT} images are allowed per product.`);
  }
  if (new Set(imageFileNames).size !== imageFileNames.length) {
    throw new ProductImportError(`Row ${rowNumber}: imageFileNames must not contain duplicate filenames.`);
  }

  const input = {
    name,
    description,
    categoryId,
    subCategoryId,
    unit,
    stock,
    price,
    discount,
    more_details: moreDetails,
    image: [],
  };
  return { product: validateProductInput(input, { requireImages: false }), imageFileNames };
}

function rowHasValues(row) {
  for (let column = 1; column <= row.cellCount; column += 1) {
    if (!isCellEmpty(row.getCell(column).value)) return true;
  }
  return false;
}

const defaultDependencies = {
  ensureDriveConfigured: assertGoogleDriveConfigured,
  resolveProductSelection,
  findProductReferences: (categoryId, subCategoryId) =>
    findProductReferences(categoryId, subCategoryId, { CategoryModel, SubCategoryModel }),
  findDuplicateProduct: (name, categoryId, subCategoryId) =>
    findDuplicateProduct(name, categoryId, subCategoryId, ProductModel),
  uploadImage: uploadImageClodinary,
  createProduct: (input) => createProductRecord(input),
};

function rowFailureReason(error, validateOnly) {
  if (
    error instanceof ProductImportError ||
    error instanceof ProductValidationError ||
    error instanceof DuplicateProductError ||
    error?.code === "DRIVE_IMAGE_ERROR"
  ) {
    return error.message;
  }
  return validateOnly
    ? "Unexpected error while validating this product."
    : "Unexpected error while creating this product.";
}

async function mapWithConcurrency(items, concurrency, callback) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, items.length);

  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await callback(items[index], index);
    }
  }));

  return results;
}

function logUnexpectedRowFailure(error, rowNumber, validateOnly) {
  if (
    error instanceof ProductImportError ||
    error instanceof ProductValidationError ||
    error instanceof DuplicateProductError ||
    error?.code === "DRIVE_IMAGE_ERROR"
  ) {
    return;
  }
  const action = validateOnly ? "Product import validation" : "Product import";
  console.error(`${action} failed on workbook row ${rowNumber}:`, error);
}

function validationFailure(rowNumber, error) {
  logUnexpectedRowFailure(error, rowNumber, true);
  if (error instanceof DuplicateProductError) {
    return { skipped: { rowNumber, reason: error.message } };
  }
  return { failed: { rowNumber, reason: rowFailureReason(error, true) } };
}

async function validateProductRows(rows, headers, dependencies) {
  const selectionCache = new Map();
  const referenceCache = new Map();
  const duplicateCache = new Map();

  const preparedRows = await mapWithConcurrency(
    rows,
    VALIDATION_CONCURRENCY,
    async ({ row, rowNumber }, index) => {
      try {
        const resolveSelection = (categorySelection, subCategorySelection) => {
          const cacheKey = JSON.stringify([categorySelection, subCategorySelection]);
          if (!selectionCache.has(cacheKey)) {
            selectionCache.set(
              cacheKey,
              Promise.resolve().then(() =>
                dependencies.resolveProductSelection(categorySelection, subCategorySelection)
              )
            );
          }
          return selectionCache.get(cacheKey);
        };
        const { product, imageFileNames } = await parseRow(
          row,
          headers,
          rowNumber,
          resolveSelection
        );
        const productKey = `${product.name.toLocaleLowerCase("en-US")}\u0000${product.categoryId}\u0000${product.subCategoryId}`;

        if (!referenceCache.has(productKey)) {
          referenceCache.set(
            productKey,
            dependencies.findProductReferences(product.categoryId, product.subCategoryId)
          );
        }
        const references = await referenceCache.get(productKey);

        if (!duplicateCache.has(productKey)) {
          duplicateCache.set(
            productKey,
            dependencies.findDuplicateProduct(
              product.name,
              product.categoryId,
              product.subCategoryId
            )
          );
        }
        const duplicate = await duplicateCache.get(productKey);

        return {
          index,
          rowNumber,
          product,
          imageFileNames,
          productKey,
          ...references,
          duplicate,
        };
      } catch (error) {
        return { index, rowNumber, error };
      }
    }
  );

  const results = new Array(rows.length);
  const candidatesByProduct = new Map();
  for (const candidate of preparedRows) {
    if (candidate.error) {
      results[candidate.index] = validationFailure(candidate.rowNumber, candidate.error);
    } else if (candidate.duplicate) {
      results[candidate.index] = {
        skipped: {
          rowNumber: candidate.rowNumber,
          reason: "A product with this name already exists in this category and subcategory.",
        },
      };
    } else {
      if (!candidatesByProduct.has(candidate.productKey)) {
        candidatesByProduct.set(candidate.productKey, []);
      }
      candidatesByProduct.get(candidate.productKey).push(candidate);
    }
  }

  await mapWithConcurrency(
    [...candidatesByProduct.values()],
    VALIDATION_CONCURRENCY,
    async (candidates) => {
      let accepted = false;
      for (const candidate of candidates) {
        if (accepted) {
          results[candidate.index] = {
            skipped: {
              rowNumber: candidate.rowNumber,
              reason: "A matching product row was already accepted earlier in this workbook.",
            },
          };
          continue;
        }

        const imageLocation = {
          categoryName: candidate.category.name,
          subCategoryName: candidate.subCategory.name,
          productName: candidate.product.name,
        };
        try {
          for (const fileName of candidate.imageFileNames) {
            await dependencies.resolveDriveImage(fileName, imageLocation);
          }
          results[candidate.index] = {
            valid: {
              rowNumber: candidate.rowNumber,
              name: candidate.product.name,
              categoryId: candidate.product.categoryId,
              subCategoryId: candidate.product.subCategoryId,
            },
          };
          accepted = true;
        } catch (error) {
          results[candidate.index] = validationFailure(candidate.rowNumber, error);
        }
      }
    }
  );

  const valid = results.flatMap((result) => result?.valid ? [result.valid] : []);
  const skipped = results.flatMap((result) => result?.skipped ? [result.skipped] : []);
  const failed = results.flatMap((result) => result?.failed ? [result.failed] : []);
  return {
    success: failed.length === 0,
    validCount: valid.length,
    skippedCount: skipped.length,
    failedCount: failed.length,
    valid,
    skipped,
    failed,
  };
}

async function uploadProductImages(candidate, dependencies) {
  const imageLocation = {
    categoryName: candidate.category.name,
    subCategoryName: candidate.subCategory.name,
    productName: candidate.product.name,
  };
  const imageUrls = [];

  for (const fileName of candidate.imageFileNames) {
    const driveImage = await dependencies.resolveDriveImage(fileName, imageLocation);
    let uploaded;
    try {
      uploaded = await dependencies.uploadImage(driveImage);
    } catch (error) {
      console.error(`Image storage upload failed for "${fileName}":`, {
        name: error?.name,
        message: error?.message || String(error),
        http_code: error?.http_code,
      });
      throw new ProductImportError(`Image "${fileName}" could not be uploaded to image storage.`);
    }

    let secureUrl;
    try {
      secureUrl = new URL(uploaded?.secure_url);
    } catch {
      throw new ProductImportError(`Image "${fileName}" upload did not return a valid secure image URL.`);
    }
    if (secureUrl.protocol !== "https:") {
      throw new ProductImportError(`Image "${fileName}" upload did not return an HTTPS image URL.`);
    }
    imageUrls.push(secureUrl.toString());
  }

  return imageUrls;
}

function importRowFailure(rowNumber, error) {
  logUnexpectedRowFailure(error, rowNumber, false);
  if (error instanceof DuplicateProductError) {
    return { skipped: { rowNumber, reason: error.message } };
  }
  return { failed: { rowNumber, reason: rowFailureReason(error, false) } };
}

async function importProductRows(rows, headers, dependencies, onProgress) {
  const selectionCache = new Map();
  const referenceCache = new Map();
  const duplicateCache = new Map();
  const preparedRows = await mapWithConcurrency(
    rows,
    VALIDATION_CONCURRENCY,
    async ({ row, rowNumber }, index) => {
      try {
        const resolveSelection = (categorySelection, subCategorySelection) => {
          const cacheKey = JSON.stringify([categorySelection, subCategorySelection]);
          if (!selectionCache.has(cacheKey)) {
            selectionCache.set(
              cacheKey,
              Promise.resolve().then(() =>
                dependencies.resolveProductSelection(categorySelection, subCategorySelection)
              )
            );
          }
          return selectionCache.get(cacheKey);
        };
        const { product, imageFileNames } = await parseRow(
          row,
          headers,
          rowNumber,
          resolveSelection
        );
        const productKey = `${product.name.toLocaleLowerCase("en-US")}\u0000${product.categoryId}\u0000${product.subCategoryId}`;

        if (!referenceCache.has(productKey)) {
          referenceCache.set(
            productKey,
            dependencies.findProductReferences(product.categoryId, product.subCategoryId)
          );
        }
        const references = await referenceCache.get(productKey);

        if (!duplicateCache.has(productKey)) {
          duplicateCache.set(
            productKey,
            dependencies.findDuplicateProduct(
              product.name,
              product.categoryId,
              product.subCategoryId
            )
          );
        }
        const duplicate = await duplicateCache.get(productKey);

        return {
          index,
          rowNumber,
          product,
          imageFileNames,
          productKey,
          ...references,
          duplicate,
        };
      } catch (error) {
        return { index, rowNumber, error };
      }
    }
  );

  const results = new Array(rows.length);
  let processedRows = 0;
  let createdCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const completeRow = async (index, result) => {
    results[index] = result;
    processedRows += 1;
    if (result.created) createdCount += 1;
    if (result.skipped) skippedCount += 1;
    if (result.failed) failedCount += 1;
    await onProgress?.({
      processedRows,
      totalRows: rows.length,
      createdCount,
      skippedCount,
      failedCount,
    });
  };

  await onProgress?.({
    processedRows: 0,
    totalRows: rows.length,
    createdCount,
    skippedCount,
    failedCount,
  });

  const candidatesByProduct = new Map();
  for (const candidate of preparedRows) {
    if (candidate.error) {
      await completeRow(
        candidate.index,
        importRowFailure(candidate.rowNumber, candidate.error)
      );
    } else if (candidate.duplicate) {
      await completeRow(candidate.index, {
        skipped: {
          rowNumber: candidate.rowNumber,
          reason: "A product with this name already exists in this category and subcategory.",
        },
      });
    } else {
      if (!candidatesByProduct.has(candidate.productKey)) {
        candidatesByProduct.set(candidate.productKey, []);
      }
      candidatesByProduct.get(candidate.productKey).push(candidate);
    }
  }

  await mapWithConcurrency(
    [...candidatesByProduct.values()],
    IMPORT_CONCURRENCY,
    async (candidates) => {
      for (const candidate of candidates) {
        try {
          candidate.imageUrls = await uploadProductImages(candidate, dependencies);
          candidate.readyForCreation = true;
          break;
        } catch (error) {
          await completeRow(
            candidate.index,
            importRowFailure(candidate.rowNumber, error)
          );
        }
      }
    }
  );

  const readyCandidates = [...candidatesByProduct.values()]
    .flatMap((candidates) => candidates.filter((candidate) => candidate.readyForCreation))
    .sort((left, right) => left.index - right.index);

  for (const initialCandidate of readyCandidates) {
    const candidates = candidatesByProduct.get(initialCandidate.productKey);
    let candidate = initialCandidate;
    let candidatePosition = candidates.indexOf(candidate);

    while (candidate) {
      try {
        const savedProduct = await dependencies.createProduct({
          ...candidate.product,
          image: candidate.imageUrls,
          category: [candidate.category._id],
          subCategory: [candidate.subCategory._id],
        });
        await completeRow(candidate.index, {
          created: {
            rowNumber: candidate.rowNumber,
            productId: savedProduct.productId,
            name: savedProduct.name,
          },
        });

        for (const duplicate of candidates.slice(candidatePosition + 1)) {
          if (!results[duplicate.index]) {
            await completeRow(duplicate.index, {
              skipped: {
                rowNumber: duplicate.rowNumber,
                reason: "A matching product row was already accepted earlier in this workbook.",
              },
            });
          }
        }
        candidate = null;
      } catch (error) {
        await completeRow(
          candidate.index,
          importRowFailure(candidate.rowNumber, error)
        );

        candidate = null;
        for (const fallback of candidates.slice(candidatePosition + 1)) {
          if (results[fallback.index]) continue;
          try {
            const duplicate = await dependencies.findDuplicateProduct(
              fallback.product.name,
              fallback.product.categoryId,
              fallback.product.subCategoryId
            );
            if (duplicate) {
              await completeRow(fallback.index, {
                skipped: {
                  rowNumber: fallback.rowNumber,
                  reason: "A product with this name already exists in this category and subcategory.",
                },
              });
              continue;
            }
            fallback.imageUrls = await uploadProductImages(fallback, dependencies);
            fallback.readyForCreation = true;
            candidate = fallback;
            candidatePosition = candidates.indexOf(fallback);
            break;
          } catch (fallbackError) {
            await completeRow(
              fallback.index,
              importRowFailure(fallback.rowNumber, fallbackError)
            );
          }
        }
      }
    }
  }

  const created = results.flatMap((result) => result?.created ? [result.created] : []);
  const skipped = results.flatMap((result) => result?.skipped ? [result.skipped] : []);
  const failed = results.flatMap((result) => result?.failed ? [result.failed] : []);
  return {
    success: failed.length === 0,
    createdCount: created.length,
    skippedCount: skipped.length,
    failedCount: failed.length,
    created,
    skipped,
    failed,
  };
}

async function processProductWorkbook(buffer, overrides = {}, { validateOnly = false, onProgress } = {}) {
  assertWorkbookBuffer(buffer);

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new ProductImportError("Unable to read workbook. Ensure the file is a valid .xlsx workbook.");
  }

  const worksheet = workbook.getWorksheet("Products");
  if (!worksheet) {
    throw new ProductImportError("Workbook must contain a Products worksheet.");
  }
  const headers = getHeaderMap(worksheet);
  const rows = [];
  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber > 1 && rowHasValues(row)) rows.push({ row, rowNumber });
  });

  if (rows.length === 0) {
    throw new ProductImportError("Workbook contains no product rows.");
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new ProductImportError(`Workbook contains ${rows.length} product rows; the limit is ${MAX_IMPORT_ROWS}.`);
  }

  const dependencies = { ...defaultDependencies, ...overrides };
  try {
    await dependencies.ensureDriveConfigured();
  } catch (error) {
    if (error instanceof GoogleDriveConfigurationError) {
      throw new ProductImportError(error.message, 503);
    }
    throw error;
  }
  if (!Object.prototype.hasOwnProperty.call(overrides, "resolveDriveImage")) {
    dependencies.resolveDriveImage = createDriveImageResolver();
  }

  if (validateOnly) {
    return validateProductRows(rows, headers, dependencies);
  }

  return importProductRows(rows, headers, dependencies, onProgress);
}

export function validateProductWorkbook(buffer, overrides = {}) {
  return processProductWorkbook(buffer, overrides, { validateOnly: true });
}

export function importProductWorkbook(buffer, overrides = {}, options = {}) {
  return processProductWorkbook(buffer, overrides, { ...options, validateOnly: false });
}
