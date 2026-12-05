import multer from "multer";
import path from "node:path";
import { MAX_IMPORT_FILE_SIZE } from "../services/productImport.constants.js";

const XLSX_MIME_TYPES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream",
  "application/zip",
]);

const workbookUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMPORT_FILE_SIZE,
    files: 1,
  },
  fileFilter(req, file, callback) {
    const isXlsxExtension = path.extname(file.originalname).toLowerCase() === ".xlsx";
    if (!isXlsxExtension || !XLSX_MIME_TYPES.has(file.mimetype)) {
      return callback(new Error("Upload must be an .xlsx workbook."));
    }
    return callback(null, true);
  },
}).single("file");

export function uploadProductWorkbook(req, res, next) {
  workbookUpload(req, res, (error) => {
    if (!error) return next();

    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        success: false,
        message: `Workbook exceeds the ${MAX_IMPORT_FILE_SIZE / 1024 / 1024} MB size limit.`,
      });
    }

    if (error instanceof multer.MulterError) {
      return res.status(400).json({
        success: false,
        message: 'Upload exactly one workbook using the multipart field "file".',
      });
    }

    return res.status(400).json({
      success: false,
      message: error.message,
    });
  });
}
