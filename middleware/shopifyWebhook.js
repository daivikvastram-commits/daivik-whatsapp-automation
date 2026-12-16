const crypto = require("node:crypto");
const logger = require("../utils/logger");

/**
 * Verify the X-Shopify-Hmac-Sha256 signature on incoming webhooks.
 *
 * Shopify signs the raw request body with the app's client secret. Requires
 * `req.rawBody` to be captured by the JSON body parser (see server.js).
 *
 * Verification is skipped with a warning when no secret is configured, so
 * deployments without one keep working. Set SHOPIFY_WEBHOOK_SECRET (or
 * SHOPIFY_CLIENT_SECRET) to enforce it.
 */
function verifyShopifyWebhook(req, res, next) {
  const secret = process.env.SHOPIFY_WEBHOOK_SECRET || process.env.SHOPIFY_CLIENT_SECRET;

  if (!secret) {
    logger.warn("Shopify webhook signature not verified: no webhook secret configured");
    return next();
  }

  const received = req.get("x-shopify-hmac-sha256") || "";
  const expected = crypto
    .createHmac("sha256", secret)
    .update(req.rawBody || Buffer.alloc(0))
    .digest("base64");

  const receivedBuffer = Buffer.from(received);
  const expectedBuffer = Buffer.from(expected);
  const valid = receivedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(receivedBuffer, expectedBuffer);

  if (!valid) {
    logger.warn("Rejected Shopify webhook with invalid signature");
    return res.status(401).json({
      success: false,
      error: "Invalid Shopify webhook signature"
    });
  }

  return next();
}

module.exports = verifyShopifyWebhook;
