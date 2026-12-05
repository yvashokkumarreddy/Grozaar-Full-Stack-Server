import ExcelJS from "exceljs";
import { MAX_IMPORT_ROWS, PRODUCT_IMPORT_HEADERS } from "../services/productImport.constants.js";

const COLUMN_WIDTHS = [24, 36, 32, 40, 14, 12, 14, 14, 36, 44];

export async function createProductImportTemplate({ categories = [], subCategories = [] } = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Grozaar";
  workbook.subject = "Bulk product import template";

  const products = workbook.addWorksheet("Products");
  products.addRow(PRODUCT_IMPORT_HEADERS);
  products.columns = PRODUCT_IMPORT_HEADERS.map((header, index) => ({
    key: header,
    width: COLUMN_WIDTHS[index],
  }));
  products.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  products.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF245B4A" },
  };
  products.views = [{ state: "frozen", ySplit: 1 }];
  products.autoFilter = {
    from: "A1",
    to: `${String.fromCharCode(64 + PRODUCT_IMPORT_HEADERS.length)}1`,
  };

  const referenceData = workbook.addWorksheet("ReferenceData");
  referenceData.columns = [
    { key: "categoryName", width: 32 },
    { key: "categoryId", width: 18 },
    { key: "separator", width: 4 },
    { key: "subCategoryLabel", width: 42 },
    { key: "subCategoryName", width: 32 },
    { key: "parentCategoryName", width: 32 },
    { key: "subCategoryId", width: 20 },
    { key: "parentCategoryId", width: 22 },
  ];
  referenceData.addRow([
    "Category name",
    "Category ID",
    "",
    "Subcategory (Parent category)",
    "Subcategory name",
    "Parent category name",
    "Subcategory ID",
    "Parent category ID",
  ]);
  const categoryNames = new Map(
    categories.map((category) => [String(category.categoryId), category.name])
  );
  categories.forEach((category, index) => {
    const rowNumber = index + 2;
    referenceData.getCell(`A${rowNumber}`).value = category.name;
    referenceData.getCell(`B${rowNumber}`).value = category.categoryId;
  });
  subCategories.forEach((subCategory, index) => {
    const rowNumber = index + 2;
    const parentCategoryName = categoryNames.get(String(subCategory.categoryId)) || "Unknown category";
    referenceData.getCell(`D${rowNumber}`).value = `${subCategory.name} (${parentCategoryName})`;
    referenceData.getCell(`E${rowNumber}`).value = subCategory.name;
    referenceData.getCell(`F${rowNumber}`).value = parentCategoryName;
    referenceData.getCell(`G${rowNumber}`).value = subCategory.subCategoryId;
    referenceData.getCell(`H${rowNumber}`).value = subCategory.categoryId;
  });
  if (categories.length === 0) referenceData.getCell("A2").value = "";
  if (subCategories.length === 0) referenceData.getCell("D2").value = "";
  referenceData.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  referenceData.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF245B4A" },
  };
  referenceData.views = [{ state: "frozen", ySplit: 1 }];

  const categoryEndRow = Math.max(categories.length + 1, 2);
  const subCategoryEndRow = Math.max(subCategories.length + 1, 2);
  workbook.definedNames.add(`ReferenceData!$A$2:$A$${categoryEndRow}`, "CategoryNames");
  workbook.definedNames.add(`ReferenceData!$D$2:$D$${subCategoryEndRow}`, "SubcategoryLabels");
  for (let row = 2; row <= MAX_IMPORT_ROWS + 1; row += 1) {
    products.getCell(`C${row}`).dataValidation = {
      type: "list",
      allowBlank: false,
      formulae: ["CategoryNames"],
      showErrorMessage: true,
      errorTitle: "Select a category",
      error: "Choose a category name from the dropdown.",
    };
    products.getCell(`D${row}`).dataValidation = {
      type: "list",
      allowBlank: false,
      formulae: ["SubcategoryLabels"],
      showErrorMessage: true,
      errorTitle: "Select a subcategory",
      error: "Choose a subcategory and parent category from the dropdown.",
    };
  }

  const instructions = workbook.addWorksheet("Instructions");
  instructions.columns = [{ width: 24 }, { width: 110 }];
  instructions.addRow(["Field", "Instructions"]);
  instructions.addRows([
    ["name", "Required product name. The matching Drive product folder must have this exact name. Duplicate names within the same category and subcategory are skipped."],
    ["description", "Required product description."],
    ["categoryId", "Select the category name from the dropdown. Numeric category IDs are also accepted if names are ambiguous."],
    ["subCategoryId", "Select the subcategory label shown as Subcategory (Parent category). Numeric subcategory IDs are also accepted if labels are ambiguous."],
    ["unit", "Required unit label, for example kg, piece, or pack."],
    ["stock", "Required non-negative number. Zero stock is allowed."],
    ["price", "Required number greater than zero."],
    ["discount", "Optional non-negative amount in the same currency as price; it cannot exceed price. Blank means zero."],
    ["more_details", 'Optional JSON object, for example {"brand":"Example","size":"500 g"}. Blank means {}.'],
    ["imageFileNames", 'Required JSON array of exact filenames inside this product folder, for example ["apple.jpg","apple-back.png"]. The folder path is category/subcategory/product; filenames can repeat in other product folders.'],
    ["Limits", "One .xlsx workbook up to 5 MB; up to 500 non-empty product rows; up to 10 images per product; each image up to 10 MB."],
    ["Drive access", "Images must be inside the matching category/subcategory/product folders under the configured Drive folder. Share the configured Drive folder with the service-account email as Viewer. Only image/jpeg, image/png, image/webp, image/gif, and image/avif are accepted."],
    ["Result", "The import response reports created, skipped (duplicates), and failed rows. Rows are numbered as they appear in this worksheet."],
  ]);
  instructions.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  instructions.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF245B4A" },
  };
  instructions.views = [{ state: "frozen", ySplit: 1 }];

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
