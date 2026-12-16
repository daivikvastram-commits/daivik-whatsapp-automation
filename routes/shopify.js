const express = require("express");
const { getFirestore } = require("firebase-admin/firestore");
const { sendTemplateMessage } = require("../services/whatsappService");
const logger = require("../utils/logger");
const CONSTANTS = require("../utils/constants");
const { normalizePhone } = require("../utils/phone");
const verifyShopifyWebhook = require("../middleware/shopifyWebhook");
const { notifyShipment } = require("../services/fulfillmentService");
const { recordCheckout, markConverted, processDueReminders } = require("../services/abandonedCartService");
const crypto = require("node:crypto");

const router = express.Router();
const db = getFirestore();

const COD_GATEWAY_MARKERS = ["cash on delivery", "cash_on_delivery"];

function isCODOrder(order) {
  const gateways = (order.payment_gateway_names || []).map(name => String(name).toLowerCase());
  return gateways.some(
    gateway => gateway === "cod" || COD_GATEWAY_MARKERS.some(marker => gateway.includes(marker))
  );
}

/**
 * Pull the fields needed for the confirmation message out of a Shopify order payload.
 */
function extractOrderDetails(order) {
  const orderName = order.name || `#${order.order_number || ""}`;
  const firstLineItem = order.line_items?.[0];

  return {
    orderName,
    orderNumber: String(order.order_number || orderName.replace("#", "")).trim(),
    shopifyOrderId: String(order.id || ""),
    phone: order.shipping_address?.phone ||
      order.customer?.phone ||
      order.billing_address?.phone ||
      order.phone,
    customerName: order.customer?.first_name ||
      order.shipping_address?.first_name ||
      "Customer",
    productName: firstLineItem?.title || firstLineItem?.name || "Your product",
    amount: order.total_price || "0.00"
  };
}

// ==========================================
// SHOPIFY COD WEBHOOK
// POST /shopify/webhook
// ==========================================

router.post("/webhook", verifyShopifyWebhook, async (req, res) => {
  try {
    const order = req.body || {};

    if (!isCODOrder(order)) {
      const orderName = order.name || `#${order.order_number || ""}`;
      logger.info("Skipping non-COD order", { orderName });
      return res.status(200).json({ success: true, skipped: true, reason: "Non-COD order" });
    }

    const details = extractOrderDetails(order);

    if (!details.phone) {
      logger.warn("COD order has no customer phone", { orderName: details.orderName });
      return res.status(200).json({ success: false, error: "Customer phone number not found" });
    }

    if (!details.shopifyOrderId) {
      throw new Error("Shopify Order ID missing");
    }

    const whatsappPhone = normalizePhone(details.phone);

    // Document ID is the Shopify order ID, so a webhook retry overwrites rather than duplicates.
    await db.collection(CONSTANTS.FIREBASE.COD_ORDERS).doc(details.shopifyOrderId).set({
      shopifyOrderId: details.shopifyOrderId,
      orderName: details.orderName,
      orderNumber: details.orderNumber,
      phone: whatsappPhone,
      customerName: details.customerName,
      productName: details.productName,
      productImageUrl: CONSTANTS.WHATSAPP.SHOPIFY_LOGO_URL,
      amount: details.amount,
      status: "pending",
      createdAt: new Date().toISOString()
    });

    await sendTemplateMessage(
      whatsappPhone,
      "cod_order_confirmation",
      "en",
      [details.customerName, details.orderName, details.productName, details.amount],
      CONSTANTS.WHATSAPP.SHOPIFY_LOGO_URL
    );

    logger.info("COD confirmation sent", { orderName: details.orderName });

    return res.status(200).json({
      success: true,
      order: details.orderName,
      phone: whatsappPhone,
      productImage: CONSTANTS.WHATSAPP.SHOPIFY_LOGO_URL,
      cod: true
    });
  } catch (error) {
    logger.error("Shopify webhook error", {
      error: error.response?.data || error.message
    });

    return res.status(500).json({
      success: false,
      error: error.response?.data || error.message
    });
  }
});

// ==========================================
// SHOPIFY FULFILLMENT WEBHOOK (fulfillments/create)
// POST /shopify/fulfillment
// ==========================================

router.post("/fulfillment", verifyShopifyWebhook, async (req, res) => {
  try {
    const result = await notifyShipment(req.body || {});
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    logger.error("Shopify fulfillment webhook error", { error: error.message });
    return res.status(500).json({ success: false, error: error.message });
  }
});

// ==========================================
// SHOPIFY CHECKOUT WEBHOOK (checkouts/create, checkouts/update)
// POST /shopify/checkout
// Records open carts for abandoned-cart reminders.
// ==========================================

router.post("/checkout", verifyShopifyWebhook, async (req, res) => {
  try {
    const result = await recordCheckout(req.body || {});
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    logger.error("Shopify checkout webhook error", { error: error.message });
    return res.status(500).json({ success: false, error: error.message });
  }
});

// ==========================================
// SHOPIFY ORDER-CREATED WEBHOOK (orders/create)
// POST /shopify/order-created
// Marks the originating checkout as converted so no reminder is sent.
// ==========================================

router.post("/order-created", verifyShopifyWebhook, async (req, res) => {
  try {
    const result = await markConverted(req.body?.checkout_token);
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    logger.error("Shopify order-created webhook error", { error: error.message });
    return res.status(500).json({ success: false, error: error.message });
  }
});

// ==========================================
// ABANDONED CART RUN (called by Cloud Scheduler)
// POST /shopify/abandoned-carts/run
// Requires header X-Scheduler-Secret matching ABANDONED_CART_RUN_SECRET.
// Fails closed: if the secret is not configured, every call is rejected.
// ==========================================

function schedulerSecretMatches(received) {
  const expected = process.env.ABANDONED_CART_RUN_SECRET || "";
  if (!expected || !received) return false;

  const receivedBuffer = Buffer.from(String(received));
  const expectedBuffer = Buffer.from(expected);
  return receivedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(receivedBuffer, expectedBuffer);
}

router.post("/abandoned-carts/run", async (req, res) => {
  if (!schedulerSecretMatches(req.get("x-scheduler-secret"))) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  try {
    const summary = await processDueReminders();
    logger.info("Abandoned cart run (scheduled)", summary);
    return res.status(200).json({ success: true, ...summary });
  } catch (error) {
    logger.error("Abandoned cart run error", { error: error.message });
    return res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
