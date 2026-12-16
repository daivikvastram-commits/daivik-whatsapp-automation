const CONSTANTS = require("./constants");

const DEFAULT_TRACKING_TEMPLATE = "order_tracking_update";
const TRACKING_URL_FALLBACK = "Please contact us for your tracking link";

/** Template used for shipment notifications. Override with TRACKING_TEMPLATE_NAME. */
function trackingTemplateName() {
  return process.env.TRACKING_TEMPLATE_NAME || DEFAULT_TRACKING_TEMPLATE;
}

function joinValues(values) {
  return values.filter(Boolean).map(String).join(", ");
}

/**
 * Extract tracking details from a Shopify fulfillment payload.
 * Shopify sends arrays (tracking_numbers, tracking_urls); older payloads use singular fields.
 * @returns {{ trackingNumber: string, trackingUrl: string, company: string }}
 */
function extractTrackingDetails(fulfillment = {}) {
  const numbers = fulfillment.tracking_numbers?.length
    ? fulfillment.tracking_numbers
    : [fulfillment.tracking_number];
  const urls = fulfillment.tracking_urls?.length
    ? fulfillment.tracking_urls
    : [fulfillment.tracking_url];

  return {
    trackingNumber: joinValues(numbers),
    trackingUrl: joinValues(urls) || TRACKING_URL_FALLBACK,
    company: fulfillment.tracking_company || ""
  };
}

/**
 * Body variables for the tracking template, in template order:
 * {{1}} customer name, {{2}} order name, {{3}} tracking ID, {{4}} tracking URL.
 */
function trackingTemplateParams({ customerName, orderName, trackingNumber, trackingUrl }) {
  return [customerName, orderName, trackingNumber, trackingUrl];
}

module.exports = {
  trackingTemplateName,
  extractTrackingDetails,
  trackingTemplateParams,
  DEFAULT_TRACKING_TEMPLATE,
  TRACKING_COLLECTION: CONSTANTS.FIREBASE.TRACKING_NOTIFICATIONS
};
