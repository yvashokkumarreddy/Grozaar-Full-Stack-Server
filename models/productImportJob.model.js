import mongoose from "mongoose";

const productImportJobSchema = new mongoose.Schema(
  {
    requestedBy: { type: Number, required: true },
    status: {
      type: String,
      enum: ["queued", "processing", "completed", "failed"],
      default: "queued",
      required: true,
    },
    workbook: { type: Buffer, required: true, select: false },
    totalRows: { type: Number, default: 0 },
    processedRows: { type: Number, default: 0 },
    createdCount: { type: Number, default: 0 },
    skippedCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    report: { type: mongoose.Schema.Types.Mixed, default: null },
    error: { type: String, default: null },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  },
  { timestamps: true }
);

productImportJobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const ProductImportJobModel = mongoose.models.ProductImportJob ||
  mongoose.model("ProductImportJob", productImportJobSchema);

export default ProductImportJobModel;
