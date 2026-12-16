const express = require("express");
const { getFirestore } = require("firebase-admin/firestore");
const bulkSender = require("../services/bulkWhatsappService");
const CONSTANTS = require("../utils/constants");

const router = express.Router();
const db = getFirestore();
const { HTTP_STATUS, FIREBASE } = CONSTANTS;

const ORDER_STATUSES = ["pending", "confirmed", "cancel_requested"];

function isConfigured(...envVars) {
  return envVars.every(name => Boolean(process.env[name]));
}

router.get("/overview", (req, res) => {
  res.json({
    queue: bulkSender.getQueueStatus(),
    integrations: {
      whatsapp: isConfigured("WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"),
      shopify: Boolean(
        process.env.SHOPIFY_STORE_DOMAIN &&
        (process.env.SHOPIFY_ACCESS_TOKEN ||
          isConfigured("SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET"))
      ),
      firebase: true
    },
    environment: process.env.NODE_ENV || "development",
    serverTime: new Date().toISOString()
  });
});

router.get("/campaigns", async (req, res, next) => {
  try {
    const snapshot = await db
      .collection(FIREBASE.CAMPAIGNS)
      .orderBy("createdAt", "desc")
      .limit(50)
      .get();

    res.json({
      campaigns: snapshot.docs.map(doc => ({ campaignId: doc.id, ...doc.data() }))
    });
  } catch (error) {
    next(error);
  }
});

router.post("/campaigns", async (req, res, next) => {
  try {
    const { name, contacts, templateName, imageUrl } = req.body || {};

    if (typeof name !== "string" || !name.trim()) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({ error: "A campaign name is required" });
    }
    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({ error: "At least one contact is required" });
    }

    const campaign = await bulkSender.saveCampaign(name.trim(), contacts, {}, { templateName, imageUrl });
    return res.status(HTTP_STATUS.CREATED).json({ campaign });
  } catch (error) {
    return next(error);
  }
});

router.post("/campaigns/:campaignId/send", async (req, res, next) => {
  try {
    const result = await bulkSender.sendCampaign(req.params.campaignId);
    return res.json({ result });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ error: error.message });
    }
    return next(error);
  }
});

router.get("/orders", async (req, res, next) => {
  try {
    const snapshot = await db
      .collection(FIREBASE.COD_ORDERS)
      .orderBy("createdAt", "desc")
      .limit(100)
      .get();

    res.json({
      orders: snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))
    });
  } catch (error) {
    next(error);
  }
});

router.patch("/orders/:orderId/status", async (req, res, next) => {
  try {
    const { status } = req.body || {};
    if (!ORDER_STATUSES.includes(status)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        error: `Status must be one of: ${ORDER_STATUSES.join(", ")}`
      });
    }

    const orderRef = db.collection(FIREBASE.COD_ORDERS).doc(req.params.orderId);
    const order = await orderRef.get();
    if (!order.exists) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({ error: "COD order not found" });
    }

    await orderRef.update({
      status,
      adminUpdatedAt: new Date().toISOString()
    });
    return res.json({ id: orderRef.id, status });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
