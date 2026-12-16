require("./config/firebase");

const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const app = require("./server");
const shopifyAccessToken = defineSecret("SHOPIFY_ACCESS_TOKEN");

function handleRequest(req, res) {
  const accessToken = shopifyAccessToken.value();
  if (accessToken) {
    process.env.SHOPIFY_ACCESS_TOKEN = accessToken;
  }
  return app(req, res);
}

exports.daivik = onRequest(
  { secrets: [shopifyAccessToken] },
  handleRequest
);
exports.api = onRequest(
  { secrets: [shopifyAccessToken] },
  handleRequest
);

// Abandoned cart reminders: Firebase creates the Cloud Scheduler job on deploy.
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { processDueReminders } = require("./services/abandonedCartService");

exports.abandonedCartReminders = onSchedule(
  { schedule: "every 5 minutes", timeZone: "Asia/Kolkata", retryCount: 0 },
  async () => {
    const summary = await processDueReminders();
    console.log("Abandoned cart run", summary);
  }
);
