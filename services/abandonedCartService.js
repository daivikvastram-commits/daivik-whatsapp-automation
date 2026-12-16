const { getFirestore } = require("firebase-admin/firestore");
const logger = require("../utils/logger");
const CONSTANTS = require("../utils/constants");
const { isValidWhatsAppNumber } = require("../utils/phone");
const {
  abandonedCartConfig,
  extractCheckoutDetails,
  reminderTemplateParams,
  checkoutButtonSuffix,
  CHECKOUT_BUTTON_BASE
} = require("../utils/abandonedCart");
const { sendTemplateMessage } = require("./whatsappService");

const db = getFirestore();
const CARTS = CONSTANTS.FIREBASE.ABANDONED_CARTS;
const CONTACTS = CONSTANTS.FIREBASE.ABANDONED_CART_CONTACTS;

/*
 * Cart status lifecycle:
 *   open -> sending -> reminded
 *                  -> failed        (template/API error; not retried)
 *   open -> skipped                 (opted out, or phone reminded recently)
 *   any  -> converted               (order placed from this checkout)
 *
 * Only "open" carts are eligible. A checkout update after a reminder does not
 * reopen the cart, so a customer is reminded at most once per checkout.
 */

const LOCKED_STATUSES = ["sending", "reminded", "failed", "converted"];

/**
 * Store or refresh an open cart from a Shopify checkouts/create or checkouts/update payload.
 * @returns {Promise<{recorded: boolean, reason?: string, status?: string}>}
 */
async function recordCheckout(checkout) {
  const details = extractCheckoutDetails(checkout);

  if (!details.token) {
    return { recorded: false, reason: "no checkout token" };
  }

  const ref = db.collection(CARTS).doc(details.token);

  if (details.completed) {
    await markConverted(details.token);
    return { recorded: true, status: "converted" };
  }

  if (!details.phone || !isValidWhatsAppNumber(details.phone)) {
    return { recorded: false, reason: "no valid phone number" };
  }

  if (!details.checkoutUrl) {
    return { recorded: false, reason: "no recovery URL" };
  }

  if (!checkoutButtonSuffix(details.checkoutUrl)) {
    return { recorded: false, reason: `recovery URL is not on ${CHECKOUT_BUTTON_BASE}` };
  }

  return db.runTransaction(async tx => {
    const snapshot = await tx.get(ref);
    const current = snapshot.exists ? snapshot.data().status : null;

    if (LOCKED_STATUSES.includes(current)) {
      return { recorded: false, reason: `cart already ${current}` };
    }

    tx.set(ref, {
      token: details.token,
      phone: details.phone,
      customerName: details.customerName,
      productName: details.productName,
      checkoutUrl: details.checkoutUrl,
      status: "open",
      updatedAt: new Date().toISOString()
    }, { merge: true });

    return { recorded: true, status: "open" };
  });
}

/** Mark a cart as converted when an order is created from its checkout. */
async function markConverted(checkoutToken) {
  if (!checkoutToken) {
    return { updated: false, reason: "no checkout token" };
  }

  await db.collection(CARTS).doc(String(checkoutToken)).set({
    token: String(checkoutToken),
    status: "converted",
    convertedAt: new Date().toISOString()
  }, { merge: true });

  return { updated: true };
}

/**
 * Claim one open cart, send its reminder, then record the outcome.
 * The claim runs in a transaction so overlapping runs cannot message the same cart twice.
 * @returns {Promise<boolean>} true when a reminder was sent
 */
async function sendReminder(token, config, nowMs) {
  const cartRef = db.collection(CARTS).doc(token);

  const claim = await db.runTransaction(async tx => {
    const cartSnapshot = await tx.get(cartRef);
    if (!cartSnapshot.exists || cartSnapshot.data().status !== "open") {
      return null;
    }

    const cart = cartSnapshot.data();
    const contactRef = db.collection(CONTACTS).doc(cart.phone);
    const contactSnapshot = await tx.get(contactRef);
    const contact = contactSnapshot.exists ? contactSnapshot.data() : {};

    if (contact.optedOut) {
      tx.update(cartRef, { status: "skipped", skipReason: "opted out" });
      return null;
    }

    const lastReminderMs = contact.lastReminderAt ? Date.parse(contact.lastReminderAt) : 0;
    if (lastReminderMs && nowMs - lastReminderMs < config.cooldownMs) {
      tx.update(cartRef, { status: "skipped", skipReason: "phone reminded recently" });
      return null;
    }

    tx.update(cartRef, { status: "sending" });
    tx.set(contactRef, {
      phone: cart.phone,
      lastReminderAt: new Date(nowMs).toISOString()
    }, { merge: true });

    return { cart, previousLastReminderAt: contact.lastReminderAt || null };
  });

  if (!claim) {
    return false;
  }

  const { cart, previousLastReminderAt } = claim;
  const contactRef = db.collection(CONTACTS).doc(cart.phone);

  try {
    await sendTemplateMessage(
      cart.phone,
      config.templateName,
      "en",
      reminderTemplateParams(cart),
      null,
      checkoutButtonSuffix(cart.checkoutUrl)
    );
  } catch (error) {
    const message = error.response?.data?.error?.message || error.message;
    logger.error("Abandoned cart reminder failed", { token, error: message });

    await cartRef.update({ status: "failed", error: message }).catch(() => {});
    // Give the phone its cooldown back, since nothing was delivered.
    await contactRef.set({ lastReminderAt: previousLastReminderAt }, { merge: true }).catch(() => {});
    return false;
  }

  // The message is already delivered at this point. If this write fails, the cart stays
  // "sending" (never resent), which is the safe direction.
  await cartRef
    .update({ status: "reminded", remindedAt: new Date(nowMs).toISOString() })
    .catch(error => logger.error("Reminder sent but status update failed", { token, error: error.message }));

  logger.info("Abandoned cart reminder sent", { token });
  return true;
}

/**
 * Find open carts that have been idle long enough and send their reminders.
 * @returns {Promise<{processed: number, sent: number}>}
 */
async function processDueReminders(nowMs = Date.now()) {
  const config = abandonedCartConfig();
  const idleSince = new Date(nowMs - config.delayMs).toISOString();
  const oldest = new Date(nowMs - config.maxAgeMs).toISOString();

  const snapshot = await db
    .collection(CARTS)
    .where("status", "==", "open")
    .where("updatedAt", ">=", oldest)
    .where("updatedAt", "<=", idleSince)
    .orderBy("updatedAt")
    .limit(config.batchSize)
    .get();

  let sent = 0;
  for (const doc of snapshot.docs) {
    // Sequential on purpose: keeps well under WhatsApp's send rate limits.
    if (await sendReminder(doc.id, config, nowMs)) {
      sent += 1;
    }
  }

  return { processed: snapshot.size, sent };
}

/**
 * Run processDueReminders on an interval. Overlapping runs are skipped.
 * Cart state lives in Firestore, so a restart does not lose or duplicate reminders.
 * @returns {NodeJS.Timeout}
 */
function startAbandonedCartScheduler() {
  const { intervalMs } = abandonedCartConfig();
  let running = false;

  logger.info("Abandoned cart scheduler started", { intervalMs });

  return setInterval(async () => {
    if (running) return;
    running = true;

    try {
      const summary = await processDueReminders();
      if (summary.processed) {
        logger.info("Abandoned cart run complete", summary);
      }
    } catch (error) {
      logger.error("Abandoned cart run failed", { error: error.message });
    } finally {
      running = false;
    }
  }, intervalMs);
}

module.exports = {
  recordCheckout,
  markConverted,
  processDueReminders,
  startAbandonedCartScheduler
};
