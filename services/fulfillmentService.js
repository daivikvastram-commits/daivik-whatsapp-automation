const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const logger = require("../utils/logger");
const CONSTANTS = require("../utils/constants");
const { normalizePhone } = require("../utils/phone");
const {
  trackingTemplateName,
  extractTrackingDetails,
  trackingTemplateParams,
  TRACKING_COLLECTION
} = require("../utils/tracking");
const { sendTemplateMessage } = require("./whatsappService");

const db = getFirestore();
const ALREADY_EXISTS = 6; // gRPC status code used by Firestore

/**
 * Work out who to message: the COD order record when present, otherwise the
 * fulfillment's destination (prepaid orders have no codOrders record).
 */
async function resolveRecipient(fulfillment) {
  const shopifyOrderId = String(fulfillment.order_id || "");
  const codSnapshot = shopifyOrderId
    ? await db.collection(CONSTANTS.FIREBASE.COD_ORDERS).doc(shopifyOrderId).get()
    : null;
  const cod = codSnapshot?.exists ? codSnapshot.data() : {};
  const destination = fulfillment.destination || {};

  const rawPhone = cod.phone || destination.phone;

  return {
    phone: rawPhone ? normalizePhone(rawPhone) : "",
    customerName: cod.customerName || destination.first_name || "Customer",
    orderName: cod.orderName || (fulfillment.name || "").split(".")[0] || `#${shopifyOrderId}`
  };
}

/**
 * Send the shipment notification for a Shopify fulfillment.
 *
 * Idempotent per fulfillment: a marker document keyed by the fulfillment ID is
 * created before sending, so a retried webhook does not message the customer
 * twice. If the send fails, the marker is removed so Shopify's retry can try again.
 *
 * @returns {Promise<{sent: boolean, reason?: string, orderName?: string}>}
 */
async function notifyShipment(fulfillment) {
  const { trackingNumber, trackingUrl } = extractTrackingDetails(fulfillment);

  if (!fulfillment.tracking_numbers?.length && !fulfillment.tracking_number) {
    return { sent: false, reason: "no tracking number on fulfillment" };
  }

  const recipient = await resolveRecipient(fulfillment);
  if (!recipient.phone) {
    logger.warn("Fulfillment has no customer phone", { fulfillmentId: fulfillment.id });
    return { sent: false, reason: "no customer phone" };
  }

  const markerRef = db.collection(TRACKING_COLLECTION).doc(String(fulfillment.id));
  try {
    await markerRef.create({
      shopifyOrderId: String(fulfillment.order_id || ""),
      trackingNumber,
      company: fulfillment.tracking_company || "",
      createdAt: FieldValue.serverTimestamp()
    });
  } catch (error) {
    if (error.code === ALREADY_EXISTS) {
      return { sent: false, reason: "already notified" };
    }
    throw error;
  }

  try {
    await sendTemplateMessage(
      recipient.phone,
      trackingTemplateName(),
      "en",
      trackingTemplateParams({
        customerName: recipient.customerName,
        orderName: recipient.orderName,
        trackingNumber,
        trackingUrl
      })
    );
  } catch (error) {
    await markerRef.delete().catch(() => {});
    throw error;
  }

  logger.info("Shipment notification sent", {
    orderName: recipient.orderName,
    company: fulfillment.tracking_company || ""
  });

  return { sent: true, orderName: recipient.orderName };
}

module.exports = { notifyShipment };
