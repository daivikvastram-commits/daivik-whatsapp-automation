const axios = require("axios");
const { getFirestore } = require("firebase-admin/firestore");
const logger = require("../utils/logger");
const CONSTANTS = require("../utils/constants");
const { normalizePhone } = require("../utils/phone");
const { messagesUrl, requestOptions } = require("../utils/whatsappApi");
const { addOrderTag } = require("./shopifyService");

const db = getFirestore();
const COD_ORDERS = CONSTANTS.FIREBASE.COD_ORDERS;

// ==========================================
// OUTBOUND MESSAGES
// ==========================================

async function postMessage(payload) {
  if (!process.env.WHATSAPP_ACCESS_TOKEN) {
    throw new Error("WHATSAPP_ACCESS_TOKEN is missing");
  }

  if (!process.env.WHATSAPP_PHONE_NUMBER_ID) {
    throw new Error("WHATSAPP_PHONE_NUMBER_ID is missing");
  }

  const response = await axios.post(messagesUrl(), payload, requestOptions());
  return response.data;
}

async function sendTextMessage(to, body) {
  const data = await postMessage({
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "text",
    text: { preview_url: false, body }
  });

  logger.info("WhatsApp text sent", { messageId: data.messages?.[0]?.id });
  return data;
}

/**
 * Send an approved template with an optional image header.
 * @param {string} to - Recipient phone number
 * @param {string} templateName - Approved Meta template name
 * @param {string} [languageCode="en"]
 * @param {Array<string|number>} [bodyParameters=[]] - Body variables, in template order
 * @param {string|null} [imageUrl=null] - Header image URL
 * @param {string|null} [urlButtonSuffix=null] - Variable for the template's first URL button
 */
async function sendTemplateMessage(
  to,
  templateName,
  languageCode = "en",
  bodyParameters = [],
  imageUrl = null,
  urlButtonSuffix = null
) {
  const components = [];

  if (imageUrl) {
    components.push({
      type: "header",
      parameters: [{ type: "image", image: { link: imageUrl } }]
    });
  }

  if (bodyParameters.length) {
    components.push({
      type: "body",
      parameters: bodyParameters.map(value => ({ type: "text", text: String(value) }))
    });
  }

  if (urlButtonSuffix) {
    components.push({
      type: "button",
      sub_type: "url",
      index: "0",
      parameters: [{ type: "text", text: String(urlButtonSuffix) }]
    });
  }

  const data = await postMessage({
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "template",
    template: {
      name: templateName,
      language: { code: languageCode },
      components
    }
  });

  logger.info("WhatsApp template sent", {
    templateName,
    messageId: data.messages?.[0]?.id
  });
  return data;
}

/** Send a text reply, logging (not throwing) on failure so the webhook flow continues. */
async function safeSend(phone, message) {
  try {
    await sendTextMessage(phone, message);
  } catch (error) {
    logger.error("WhatsApp reply failed", {
      error: error.response?.data?.error?.message || error.message
    });
  }
}

// ==========================================
// COD ORDER LOOKUP
// ==========================================

/** Pending COD orders for a customer, newest first. */
async function getPendingCODOrders(phone) {
  const snapshot = await db
    .collection(COD_ORDERS)
    .where("phone", "==", normalizePhone(phone))
    .get();

  logger.debug("Pending COD lookup", { found: snapshot.size });

  return snapshot.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(order => order.status === "pending")
    .sort((a, b) =>
      new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
}

/**
 * Find one pending order. With no order number, returns the order only when it is unambiguous.
 */
async function getPendingCODOrder(phone, orderNumber) {
  const orders = await getPendingCODOrders(phone);

  if (!orders.length) {
    return null;
  }

  if (!orderNumber) {
    return orders.length === 1 ? orders[0] : null;
  }

  const wanted = String(orderNumber);
  return orders.find(order => {
    const storedOrderNumber = String(order.orderNumber || "");
    const storedOrderName = String(order.orderName || "").replace(/^#/, "");
    return storedOrderNumber === wanted || storedOrderName === wanted;
  }) || null;
}

function pendingOrderOptions(orders) {
  return orders
    .map(order => {
      const orderNumber = String(order.orderNumber || order.orderName || order.id).replace(/^#/, "");
      return `YES ${orderNumber}\nNO ${orderNumber}`;
    })
    .join("\n\n");
}

// ==========================================
// COD DECISIONS
// ==========================================

const CONFIRM_DECISION = {
  status: "confirmed",
  response: "YES",
  shopifyTag: "COD Confirmed",
  reply: orderName =>
    `Thank you! 🙏\n\nYour Daivik Vastram COD order ${orderName} has been confirmed successfully.\n\nWe will dispatch your order shortly. 📦❤️`
};

const CANCEL_DECISION = {
  status: "cancel_requested",
  response: "NO",
  shopifyTag: "COD Cancel Requested",
  reply: orderName =>
    `We have received your cancellation request for order ${orderName}. 🙏\n\nOur team will process it shortly.`
};

/**
 * Record a customer's YES/NO decision on their pending COD order, tag it in Shopify,
 * and send a confirmation reply.
 */
async function applyCODDecision(phone, orderNumber, decision) {
  const order = await getPendingCODOrder(phone, orderNumber);

  if (!order) {
    logger.info("No pending COD order matched a customer reply");
    return;
  }

  await db.collection(COD_ORDERS).doc(order.id).update({
    status: decision.status,
    response: decision.response,
    respondedAt: new Date().toISOString()
  });

  logger.info("COD order decision recorded", {
    orderName: order.orderName,
    status: decision.status
  });

  try {
    await addOrderTag(order.shopifyOrderId, decision.shopifyTag);
  } catch (error) {
    logger.error("Shopify tag failed", { tag: decision.shopifyTag, error: error.message });
  }

  await safeSend(phone, decision.reply(order.orderName));
}

// ==========================================
// INCOMING MESSAGES
// ==========================================

/** Text commands: "YES"/"CONFIRM" or "NO"/"CANCEL", optionally followed by an order number. */
const TEXT_COMMANDS = [
  { pattern: /^(YES|CONFIRM)(?:\s*#?(\d+))?$/, decision: CONFIRM_DECISION, verb: "confirm" },
  { pattern: /^(NO|CANCEL)(?:\s*#?(\d+))?$/, decision: CANCEL_DECISION, verb: "cancel" }
];

async function handleTextMessage(phone, body) {
  const text = body.trim().toUpperCase();
  logger.debug("Customer text received", { length: text.length });

  for (const { pattern, decision, verb } of TEXT_COMMANDS) {
    const match = text.match(pattern);
    if (!match) continue;

    const orderNumber = match[2];

    // Without an order number, ask the customer to choose when several orders are pending.
    if (!orderNumber) {
      const orders = await getPendingCODOrders(phone);
      if (orders.length > 1) {
        await safeSend(
          phone,
          `We found multiple pending COD orders on this number. 🙏\n\nPlease reply for the order you want to ${verb}:\n\n${pendingOrderOptions(orders)}`
        );
        return;
      }
    }

    await applyCODDecision(phone, orderNumber, decision);
    return;
  }

  // Other text is intentionally ignored.
}

/** Quick-reply buttons from message templates. */
async function handleButtonReply(phone, label) {
  if (label.includes("CONFIRM")) {
    await applyCODDecision(phone, undefined, CONFIRM_DECISION);
  } else if (label.includes("CANCEL")) {
    await applyCODDecision(phone, undefined, CANCEL_DECISION);
  }
}

async function handleIncomingMessage(message) {
  const phone = message.from;
  logger.info("Incoming WhatsApp message", { type: message.type, id: message.id });

  switch (message.type) {
    case "text":
      return handleTextMessage(phone, message.text?.body || "");

    case "button": {
      const text = (message.button?.text || "").trim().toUpperCase();
      const payload = (message.button?.payload || "").trim().toUpperCase();
      return handleButtonReply(phone, `${text} ${payload}`);
    }

    case "interactive": {
      const reply = message.interactive?.button_reply;
      const id = (reply?.id || "").toUpperCase();
      const title = (reply?.title || "").toUpperCase();

      if (id === "COD_CONFIRM") {
        return applyCODDecision(phone, undefined, CONFIRM_DECISION);
      }
      if (id === "COD_CANCEL") {
        return applyCODDecision(phone, undefined, CANCEL_DECISION);
      }
      return handleButtonReply(phone, title);
    }

    default:
      return undefined;
  }
}

function handleStatusUpdate(status) {
  const details = {
    id: status.id,
    status: status.status,
    timestamp: status.timestamp
  };

  if (status.errors?.length) {
    logger.warn("WhatsApp delivery status with errors", { ...details, errors: status.errors });
  } else {
    logger.debug("WhatsApp delivery status", details);
  }
}

module.exports = {
  sendTextMessage,
  sendTemplateMessage,
  handleIncomingMessage,
  handleStatusUpdate
};
