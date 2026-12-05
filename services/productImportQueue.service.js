import { Queue } from "bullmq";
import IORedis from "ioredis";

export const PRODUCT_IMPORT_QUEUE_NAME = "product-imports";

export class ProductImportQueueConfigurationError extends Error {
  constructor() {
    super("Product import jobs are not configured. Set REDIS_URL.");
    this.name = "ProductImportQueueConfigurationError";
  }
}

let connection;
let queue;

export function getProductImportQueue() {
  if (!process.env.REDIS_URL) {
    throw new ProductImportQueueConfigurationError();
  }

  if (!queue) {
    connection = new IORedis(process.env.REDIS_URL, {
      connectTimeout: 5000,
      maxRetriesPerRequest: 1,
      retryStrategy: (attempt) => attempt > 3 ? null : Math.min(attempt * 500, 2000),
    });
    connection.on("error", (error) => {
      console.error("Product import Redis connection failed:", error.message);
    });
    queue = new Queue(PRODUCT_IMPORT_QUEUE_NAME, { connection });
  }

  return queue;
}
