import ProductModel from "../models/product.model.js";
import CategoryModel from "../models/category.model.js";
import SubCategoryModel from "../models/subCategory.model.js";

export class ProductValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ProductValidationError";
    this.code = "PRODUCT_VALIDATION";
  }
}

export class DuplicateProductError extends Error {
  constructor() {
    super("A product with this name already exists in this category and subcategory.");
    this.name = "DuplicateProductError";
    this.code = "DUPLICATE_PRODUCT";
  }
}

const positiveInteger = (value, label) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ProductValidationError(`${label} must be a positive whole number.`);
  }
  return parsed;
};

const nonNegativeNumber = (value, label) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new ProductValidationError(`${label} must be a non-negative number.`);
  }
  return parsed;
};

export function validateProductInput(input, { requireImages = true } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ProductValidationError("Product data must be an object.");
  }

  const name = typeof input.name === "string" ? input.name.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const unit = typeof input.unit === "string" ? input.unit.trim() : "";

  if (!name || !description || !unit) {
    throw new ProductValidationError("Name, description, and unit are required.");
  }

  const image = Array.isArray(input.image) ? input.image.filter(Boolean) : [];
  if (requireImages && image.length === 0) {
    throw new ProductValidationError("At least one product image is required.");
  }

  const price = Number(input.price);
  if (!Number.isFinite(price) || price <= 0) {
    throw new ProductValidationError("Price must be a number greater than zero.");
  }

  if (input.stock === undefined || input.stock === null || input.stock === "") {
    throw new ProductValidationError("Stock is required.");
  }
  const stock = nonNegativeNumber(input.stock, "Stock");

  const discount = input.discount === undefined || input.discount === null || input.discount === ""
    ? 0
    : nonNegativeNumber(input.discount, "Discount");
  if (discount > price) {
    throw new ProductValidationError("Discount cannot be greater than price.");
  }

  const moreDetails = input.more_details === undefined || input.more_details === null
    ? {}
    : input.more_details;
  if (typeof moreDetails !== "object" || Array.isArray(moreDetails)) {
    throw new ProductValidationError("more_details must be a JSON object.");
  }

  return {
    name,
    description,
    categoryId: positiveInteger(input.categoryId, "categoryId"),
    subCategoryId: positiveInteger(input.subCategoryId, "subCategoryId"),
    unit,
    stock,
    price,
    discount,
    more_details: moreDetails,
    image,
    category: input.category,
    subCategory: input.subCategory,
    publish: input.publish ?? true,
  };
}

const lean = (query) => query && typeof query.lean === "function" ? query.lean() : query;

export async function findProductReferences(categoryId, subCategoryId, models = {}) {
  const Category = models.CategoryModel || CategoryModel;
  const SubCategory = models.SubCategoryModel || SubCategoryModel;
  const category = await lean(Category.findOne({ categoryId }));
  if (!category) {
    throw new ProductValidationError(`Category ${categoryId} was not found.`);
  }

  const subCategory = await lean(SubCategory.findOne({ subCategoryId }));
  if (!subCategory) {
    throw new ProductValidationError(`Subcategory ${subCategoryId} was not found.`);
  }
  if (Number(subCategory.categoryId) !== categoryId) {
    throw new ProductValidationError(
      `Subcategory ${subCategoryId} does not belong to category ${categoryId}.`
    );
  }

  return { category, subCategory };
}

export async function findDuplicateProduct(name, categoryId, subCategoryId, Product = ProductModel) {
  const query = Product.findOne({ name, categoryId, subCategoryId })
    .collation({ locale: "en", strength: 2 });
  return lean(query);
}

export async function createProductRecord(input, models = {}) {
  const Product = models.ProductModel || ProductModel;
  const product = validateProductInput(input);
  const { category, subCategory } = await findProductReferences(
    product.categoryId,
    product.subCategoryId,
    models
  );

  if (await findDuplicateProduct(product.name, product.categoryId, product.subCategoryId, Product)) {
    throw new DuplicateProductError();
  }

  const latestProduct = await lean(
    Product.findOne({ productId: { $type: "number" } })
      .sort({ productId: -1 })
      .select("productId")
  );

  return Product.create({
    ...product,
    category: product.category ?? [category._id],
    subCategory: product.subCategory ?? [subCategory._id],
    productId: (latestProduct?.productId || 0) + 1,
  });
}
