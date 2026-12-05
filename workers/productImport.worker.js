import "dotenv/config";
import { Worker } from "bullmq";
import IORedis from "ioredis";
import mongoose from "mongoose";
import connectDB from "../config/connectDB.js";
import ProductImportJobModel from "../models/productImportJob.model.js";
import { importProductWorkbook } from "../services/productImport.service.js";
import { PRODUCT_IMPORT_QUEUE_NAME } from "../services/productImportQueue.service.js";

if (!process.env.REDIS_URL) {
  throw new Error("Set REDIS_URL before starting the product import worker.");
}

await connectDB();

const connection = new IORedis(process.env.REDIS_URL, {
  maxRetriesPerRequest: null,
});

const worker = new Worker(
  PRODUCT_IMPORT_QUEUE_NAME,
  async (queueJob) => {
    const importJob = await ProductImportJobModel.findById(queueJob.data.jobId)
      .select("+workbook");
    if (!importJob?.workbook) {
      throw new Error("Product import job or uploaded workbook was not found.");
    }

    await ProductImportJobModel.updateOne(
      { _id: importJob._id },
      { $set: { status: "processing", error: null } }
    );

    try {
      const report = await importProductWorkbook(importJob.workbook, {}, {
        onProgress: async (progress) => {
          await ProductImportJobModel.updateOne(
            { _id: importJob._id },
            {
              $max: {
                totalRows: progress.totalRows,
                processedRows: progress.processedRows,
                createdCount: progress.createdCount,
                skippedCount: progress.skippedCount,
                failedCount: progress.failedCount,
              },
            }
          );
        },
      });

      await ProductImportJobModel.updateOne(
        { _id: importJob._id },
        {
          $set: {
            status: "completed",
            totalRows: report.createdCount + report.skippedCount + report.failedCount,
            processedRows: report.createdCount + report.skippedCount + report.failedCount,
            createdCount: report.createdCount,
            skippedCount: report.skippedCount,
            failedCount: report.failedCount,
            report,
          },
          $unset: { workbook: 1 },
        }
      );
      return { status: "completed" };
    } catch (error) {
      await ProductImportJobModel.updateOne(
        { _id: importJob._id },
        {
          $set: {
            status: "failed",
            error: "Product import job could not be completed.",
          },
          $unset: { workbook: 1 },
        }
      );
      throw error;
    }
  },
  { connection, concurrency: 1 }
);

worker.on("failed", (job, error) => {
  console.error(`Product import job ${job?.id || "unknown"} failed:`, error.message);
});

async function shutdown() {
  await worker.close();
  await connection.quit();
  await mongoose.disconnect();
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
