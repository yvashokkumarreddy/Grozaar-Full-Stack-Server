import {
  CheckoutReservationError,
  confirmCheckoutReservation,
  reserveCheckout,
  releaseCheckoutReservation,
} from "../services/checkoutReservation.service.js";

export async function reserveCheckoutController(req, res) {
  try {
    const reservation = await reserveCheckout({
      idempotencyKey: req.get("Idempotency-Key"),
      userId: req.user.user_id,
      items: req.body.items,
      ttlMinutes: Number(process.env.CHECKOUT_RESERVATION_TTL_MINUTES) || 15,
    });
    return res.json({
      success: true,
      reservation,
    });
  } catch (error) {
    return respondReservationError(res, error);
  }
}

export async function confirmCheckoutReservationController(req, res) {
  try {
    const reservation = await confirmCheckoutReservation(
      req.params.idempotencyKey,
      req.user.user_id
    );
    if (!reservation) {
      return res.status(404).json({ success: false, message: "Reservation not found or already finalized." });
    }
    return res.json({ success: true, reservation });
  } catch (error) {
    return respondReservationError(res, error);
  }
}

export async function releaseCheckoutReservationController(req, res) {
  try {
    const reservation = await releaseCheckoutReservation(
      req.params.idempotencyKey,
      req.user.user_id
    );
    if (!reservation) {
      return res.status(404).json({ success: false, message: "Reservation not found or already finalized." });
    }
    return res.json({ success: true, reservation });
  } catch (error) {
    return respondReservationError(res, error);
  }
}

function respondReservationError(res, error) {
  if (error instanceof CheckoutReservationError) {
    return res.status(error.statusCode).json({ success: false, message: error.message });
  }
  console.error("Checkout reservation failed:", error);
  return res.status(500).json({ success: false, message: "Checkout reservation could not be completed." });
}
