const { timingSafeEqual } = require("node:crypto");
const logger = require("../utils/logger");
const {
  handleIncomingMessage,
  handleStatusUpdate
} = require("../services/whatsappService");

function tokensMatch(provided, expected) {
  const providedBuffer = Buffer.from(String(provided));
  const expectedBuffer = Buffer.from(String(expected));
  return providedBuffer.length === expectedBuffer.length &&
    timingSafeEqual(providedBuffer, expectedBuffer);
}

/**
 * Meta webhook verification handshake.
 * GET /webhook?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...
 */
function verifyWebhook(req, res) {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;

  if (mode === "subscribe" && token && expected && tokensMatch(token, expected)) {
    logger.info("WhatsApp webhook verified");
    return res.status(200).send(challenge);
  }

  logger.warn("WhatsApp webhook verification failed");
  return res.sendStatus(403);
}

/** Run one unit of webhook work so a failure is logged and never blocks the rest. */
async function runIsolated(label, task) {
  try {
    await task();
  } catch (error) {
    logger.error(`WhatsApp ${label} failed`, { error: error.message });
  }
}

/**
 * Incoming messages and delivery status updates.
 * Processing completes before replying so the work is not cut short on serverless
 * runtimes. Always responds 200 once the payload is handled, so Meta does not retry
 * events that already failed here.
 */
async function receiveWebhook(req, res) {
  const body = req.body || {};

  if (body.object !== "whatsapp_business_account") {
    logger.debug("Ignoring non-WhatsApp webhook");
    return res.sendStatus(200);
  }

  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value || {};

      for (const message of value.messages || []) {
        await runIsolated("message handling", () => handleIncomingMessage(message));
      }

      for (const status of value.statuses || []) {
        await runIsolated("status handling", async () => handleStatusUpdate(status));
      }
    }
  }

  return res.sendStatus(200);
}

module.exports = {
  verifyWebhook,
  receiveWebhook
};
