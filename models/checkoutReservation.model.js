import mongoose from "mongoose";

const reservationItemSchema = new mongoose.Schema(
  {
    productId: { type: Number, required: true },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const checkoutReservationSchema = new mongoose.Schema(
  {
    idempotencyKey: { type: String, required: true, unique: true, maxlength: 200 },
    payloadHash: { type: String, required: true, index: true },
    user_id: { type: Number, required: true, index: true },
    items: { type: [reservationItemSchema], required: true },
    status: {
      type: String,
      enum: ["reserved", "confirmed", "released", "expired"],
      default: "reserved",
      index: true,
    },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

checkoutReservationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const CheckoutReservationModel =
  mongoose.models.CheckoutReservation ||
  mongoose.model("CheckoutReservation", checkoutReservationSchema);

export default CheckoutReservationModel;
