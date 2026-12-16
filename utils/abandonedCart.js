const { normalizePhone } = require("./phone");

const DEFAULT_TEMPLATE = "abandoned_cart_reminder";
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function positiveIntEnv(name, fallback) {
  const value = Number.parseInt(process.env[name], 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Abandoned cart settings, read from the environment on each call.
 * - ABANDONED_CART_DELAY_MINUTES: wait after the last cart change before reminding (default 60)
 * - ABANDONED_CART_MAX_AGE_HOURS: ignore carts older than this (default 24)
 * - ABANDONED_CART_COOLDOWN_DAYS: at most one reminder per phone in this window (default 7)
 * - ABANDONED_CART_INTERVAL_MINUTES: how often the scheduler checks (default 5)
 * - ABANDONED_CART_BATCH_SIZE: max carts processed per run (default 50)
 * - ABANDONED_CART_TEMPLATE_NAME: approved Meta template (default abandoned_cart_reminder)
 */
function abandonedCartConfig() {
  return {
    templateName: process.env.ABANDONED_CART_TEMPLATE_NAME || DEFAULT_TEMPLATE,
    delayMs: positiveIntEnv("ABANDONED_CART_DELAY_MINUTES", 60) * MINUTE_MS,
    maxAgeMs: positiveIntEnv("ABANDONED_CART_MAX_AGE_HOURS", 24) * HOUR_MS,
    cooldownMs: positiveIntEnv("ABANDONED_CART_COOLDOWN_DAYS", 7) * DAY_MS,
    intervalMs: positiveIntEnv("ABANDONED_CART_INTERVAL_MINUTES", 5) * MINUTE_MS,
    batchSize: positiveIntEnv("ABANDONED_CART_BATCH_SIZE", 50)
  };
}

/**
 * Pull the fields needed for a reminder out of a Shopify checkout payload.
 * @returns {{token: string, phone: string, customerName: string, productName: string,
 *            checkoutUrl: string, completed: boolean}}
 */
function extractCheckoutDetails(checkout = {}) {
  const firstLineItem = checkout.line_items?.[0];
  const rawPhone = checkout.phone ||
    checkout.shipping_address?.phone ||
    checkout.billing_address?.phone ||
    checkout.customer?.phone;

  return {
    token: String(checkout.token || ""),
    phone: rawPhone ? normalizePhone(rawPhone) : "",
    customerName: checkout.shipping_address?.first_name ||
      checkout.customer?.first_name ||
      "Customer",
    productName: firstLineItem?.title || firstLineItem?.name || "your selected items",
    checkoutUrl: checkout.abandoned_checkout_url || "",
    completed: Boolean(checkout.completed_at)
  };
}

/**
 * Base of the template's "Complete your order" URL button. The template must use
 * https://daivikvastram.com/{{1}} as its button URL; the variable is the suffix below.
 */
const CHECKOUT_BUTTON_BASE = "https://daivikvastram.com/";

/** Body variables for the reminder template: {{1}} customer name, {{2}} product name. */
function reminderTemplateParams({ customerName, productName }) {
  return [customerName, productName];
}

/**
 * Suffix for the URL button variable: the checkout link with the store domain removed.
 * Returns null when the checkout link is not on the button's domain.
 */
function checkoutButtonSuffix(checkoutUrl) {
  if (!checkoutUrl || !checkoutUrl.startsWith(CHECKOUT_BUTTON_BASE)) {
    return null;
  }
  return checkoutUrl.slice(CHECKOUT_BUTTON_BASE.length);
}

module.exports = {
  abandonedCartConfig,
  extractCheckoutDetails,
  reminderTemplateParams,
  checkoutButtonSuffix,
  CHECKOUT_BUTTON_BASE,
  DEFAULT_TEMPLATE
};
