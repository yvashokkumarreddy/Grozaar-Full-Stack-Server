import {
  importProductWorkbook,
  ProductImportError,
  validateProductWorkbook,
} from "../services/productImport.service.js";
import ProductImportJobModel from "../models/productImportJob.model.js";
import {
  getProductImportQueue,
  ProductImportQueueConfigurationError,
} from "../services/productImportQueue.service.js";

async function handleProductWorkbook(req, res, processWorkbook, action) {
  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: 'Upload an .xlsx workbook using the multipart field "file".',
    });
  }

  try {
    const report = await processWorkbook(req.file.buffer);
    return res.status(report.failedCount > 0 ? 207 : 200).json(report);
  } catch (error) {
    if (error instanceof ProductImportError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error(`Product import ${action} failed:`, error);
    return res.status(500).json({
      success: false,
      message: `Product import ${action} could not be completed.`,
    });
  }
}

export function importProductsController(req, res) {
  return handleProductWorkbook(req, res, importProductWorkbook, "import");
}

export function validateProductImportController(req, res) {
  return handleProductWorkbook(req, res, validateProductWorkbook, "validation");
}

export async function startProductImportJobController(req, res) {
  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: 'Upload an .xlsx workbook using the multipart field "file".',
    });
  }

  let importJob;
  try {
    const queue = getProductImportQueue();
    importJob = await ProductImportJobModel.create({
      requestedBy: req.user.user_id,
      workbook: req.file.buffer,
      status: "queued",
    });
    const jobId = importJob._id.toString();
    await queue.add(
      "process-product-import",
      { jobId },
      {
        jobId,
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: { count: 100 },
      }
    );

    return res.status(202).json({
      success: true,
      jobId,
      status: "queued",
      progress: {
        processedRows: 0,
        totalRows: 0,
        createdCount: 0,
        skippedCount: 0,
        failedCount: 0,
      },
    });
  } catch (error) {
    if (importJob) {
      try {
        await ProductImportJobModel.updateOne(
          { _id: importJob._id },
          {
            $set: { status: "failed", error: "Product import could not be queued." },
            $unset: { workbook: 1 },
          }
        );
      } catch (updateError) {
        console.error("Could not mark product import job as failed:", updateError);
      }
    }

    if (error instanceof ProductImportQueueConfigurationError) {
      return res.status(503).json({ success: false, message: error.message });
    }
    console.error("Could not queue product import:", error);
    return res.status(503).json({
      success: false,
      message: "Product import queue is temporarily unavailable.",
    });
  }
}

export async function getProductImportJobController(req, res) {
  const { jobId } = req.params;
  if (!/^[\da-f]{24}$/i.test(jobId)) {
    return res.status(400).json({ success: false, message: "Invalid product import job ID." });
  }

  try {
    const importJob = await ProductImportJobModel.findOne({
      _id: jobId,
      requestedBy: req.user.user_id,
    })
      .select("-workbook")
      .lean();
    if (!importJob) {
      return res.status(404).json({ success: false, message: "Product import job not found." });
    }

    return res.json({
      success: true,
      job: {
        jobId: importJob._id.toString(),
        status: importJob.status,
        progress: {
          processedRows: importJob.processedRows,
          totalRows: importJob.totalRows,
          createdCount: importJob.createdCount,
          skippedCount: importJob.skippedCount,
          failedCount: importJob.failedCount,
        },
        report: importJob.report,
        error: importJob.error,
        createdAt: importJob.createdAt,
        updatedAt: importJob.updatedAt,
      },
    });
  } catch (error) {
    console.error("Could not get product import job:", error);
    return res.status(500).json({
      success: false,
      message: "Could not retrieve product import status.",
    });
  }
}
