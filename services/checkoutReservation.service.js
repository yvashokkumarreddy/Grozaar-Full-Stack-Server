import crypto from "node:crypto";
import CheckoutReservationModel from "../models/checkoutReservation.model.js";
import ProductModel from "../models/product.model.js";

export class CheckoutReservationError extends Error {
  constructor(message, statusCode = 409) {
    super(message);
    this.name = "CheckoutReservationError";
    this.statusCode = statusCode;
  }
}

export function getCheckoutPayloadHash(payload) {
  const canonical = JSON.stringify(
    Object.fromEntries(
      Object.entries(payload).sort(([left], [right]) => left.localeCompare(right))
    )
  );
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export function normalizeCheckoutItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new CheckoutReservationError("At least one reservation item is required.", 400);
  }

  const quantities = new Map();
  for (const item of items) {
    const productId = Number(item.productId);
    const quantity = Number(item.quantity);
    if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(quantity) || quantity <= 0) {
      throw new CheckoutReservationError("Each item must have a positive productId and quantity.", 400);
    }
    quantities.set(productId, (quantities.get(productId) || 0) + quantity);
  }

  return [...quantities.entries()].map(([productId, quantity]) => ({ productId, quantity }));
}

export async function reserveCheckout({
  idempotencyKey,
  userId,
  items,
  ttlMinutes = 15,
  now = new Date(),
}) {
  const key = String(idempotencyKey || "").trim();
  if (!key || key.length > 200) {
    throw new CheckoutReservationError("A valid idempotency key is required.", 400);
  }

  const normalizedItems = normalizeCheckoutItems(items);
  const payloadHash = getCheckoutPayloadHash({ userId, items: normalizedItems });
  const existing = await CheckoutReservationModel.findOne({ idempotencyKey: key }).lean();

  if (existing) {
    if (existing.user_id !== userId) {
      throw new CheckoutReservationError("Idempotency key is not valid for this user.");
    }
    if (existing.payloadHash !== payloadHash) {
      throw new CheckoutReservationError("Idempotency key was already used with a different payload.");
    }
    if (existing.status === "expired" || existing.expiresAt <= now) {
      throw new CheckoutReservationError("The existing reservation has expired.", 410);
    }
    return existing;
  }

  const reservation = await CheckoutReservationModel.create({
    idempotencyKey: key,
    payloadHash,
    user_id: userId,
    items: normalizedItems,
    status: "reserved",
    expiresAt: new Date(now.getTime() + ttlMinutes * 60 * 1000),
  });

  const reserved = [];
  try {
    for (const item of normalizedItems) {
      const product = await ProductModel.findOneAndUpdate(
        {
          productId: item.productId,
          publish: true,
          stock: { $gte: item.quantity },
        },
        { $inc: { stock: -item.quantity, reserved: item.quantity } },
        { new: true }
      );
      if (!product) {
        throw new CheckoutReservationError(
          `Insufficient stock for product ${item.productId}.`,
          409
        );
      }
      reserved.push(item);
    }
  } catch (error) {
    await releaseReservedItems(reserved);
    await CheckoutReservationModel.updateOne(
      { _id: reservation._id },
      { $set: { status: "released" } }
    );
    throw error;
  }

  return reservation.toObject();
}

async function releaseReservedItems(items) {
  for (const item of items) {
    await ProductModel.updateOne(
      { productId: item.productId },
      { $inc: { stock: item.quantity, reserved: -item.quantity } }
    );
  }
}

export async function confirmCheckoutReservation(idempotencyKey, userId) {
  const reservation = await CheckoutReservationModel.findOneAndUpdate(
    { idempotencyKey: String(idempotencyKey), user_id: userId, status: "reserved" },
    { $set: { status: "confirmed" } },
    { new: true }
  );

  if (reservation) {
    for (const item of reservation.items) {
      await ProductModel.updateOne(
        { productId: item.productId },
        { $inc: { reserved: -item.quantity } }
      );
    }
  }

  return reservation?.toObject() || null;
}

export async function releaseCheckoutReservation(idempotencyKey, userId) {
  const reservation = await CheckoutReservationModel.findOneAndUpdate(
    {
      idempotencyKey: String(idempotencyKey),
      user_id: userId,
      status: { $in: ["reserved", "expired"] },
    },
    { $set: { status: "released" } },
    { new: true }
  );

  if (reservation) {
    await releaseReservedItems(
      reservation.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      }))
    );
  }

  return reservation?.toObject() || null;
}
