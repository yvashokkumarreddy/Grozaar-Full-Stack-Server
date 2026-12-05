import { Router } from 'express'
import auth from '../middleware/auth.js'
import {createShippingLabel,getShippingLabelByOrderId, CashOnDeliveryOrderController, deleteOrder, getAllOrdersController, getOrderById, getOrderDetailsController, paymentController, reserveItems, updateOrderStatus, webhookStripe, createOnlineOrder } from '../controllers/order.controller.js'
import {
  confirmCheckoutReservationController,
  reserveCheckoutController,
  releaseCheckoutReservationController,
} from '../controllers/checkoutReservation.controller.js'

const orderRouter = Router()

orderRouter.post('/checkout/reservations', auth, reserveCheckoutController)
orderRouter.post('/checkout/reservations/:idempotencyKey/confirm', auth, confirmCheckoutReservationController)
orderRouter.post('/checkout/reservations/:idempotencyKey/release', auth, releaseCheckoutReservationController)
orderRouter.post("/cash-on-delivery",auth,CashOnDeliveryOrderController)
orderRouter.post('/checkout',paymentController)
orderRouter.post('/webhook',webhookStripe)
orderRouter.get("/order-list",auth,getOrderDetailsController)
orderRouter.post('/delete',auth,deleteOrder)
orderRouter.post('/all-orders',auth,getAllOrdersController)
orderRouter.post('/admin/reserve-items',auth,reserveItems)
orderRouter.post('/order-details',auth,getOrderById)
orderRouter.post('/update-status',auth,updateOrderStatus)
orderRouter.post("/create-shipping-label", createShippingLabel);
orderRouter.post("/get-label", getShippingLabelByOrderId);
orderRouter.post("/create-online-order", createOnlineOrder);

export default orderRouter 