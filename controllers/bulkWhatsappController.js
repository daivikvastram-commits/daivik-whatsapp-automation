const bulkSender = require("../services/bulkWhatsappService");
const logger = require("../utils/logger");
const CONSTANTS = require("../utils/constants");
const { prepareTemplateContacts } = require("../utils/bulkTemplate");

const { HTTP_STATUS, ERROR_CODES, WHATSAPP } = CONSTANTS;

/** Send a JSON error using the error's HTTP status, falling back to the given default. */
function sendError(res, error, { fallbackStatus, code }) {
  const status = error.status || fallbackStatus;
  const isNotFound = status === HTTP_STATUS.NOT_FOUND;
  return res.status(status).json({
    error: error.message,
    code: isNotFound ? ERROR_CODES.CAMPAIGN_NOT_FOUND : code
  });
}

function badRequest(res, error, code) {
  return res.status(HTTP_STATUS.BAD_REQUEST).json({ error, code });
}

/**
 * Send bulk messages to contacts
 * POST /bulk/send
 * Body: { contacts, campaignName?, saveCampaign?, templateName?, imageUrl? }
 */
async function sendBulkMessages(req, res) {
  try {
    const { contacts, campaignName, saveCampaign, templateName, imageUrl } = req.body || {};

    if (!Array.isArray(contacts) || contacts.length === 0) {
      return badRequest(res, "contacts array is required and must not be empty", ERROR_CODES.INVALID_CONTACTS);
    }

    if (contacts.length > WHATSAPP.MAX_BATCH_SIZE) {
      return badRequest(res, `Maximum ${WHATSAPP.MAX_BATCH_SIZE} contacts per batch`, ERROR_CODES.INVALID_CONTACTS);
    }

    const options = { templateName, imageUrl };
    const preparedContacts = prepareTemplateContacts(contacts, options);

    let campaignId = null;
    if (saveCampaign && campaignName) {
      const campaign = await bulkSender.saveCampaign(campaignName, preparedContacts, {}, options);
      campaignId = campaign.campaignId;
      logger.info("Campaign saved during bulk send", { campaignId });
    }

    const queueInfo = bulkSender.addBatchToQueue(preparedContacts, options);
    logger.info("Bulk messages queued", { count: contacts.length, queueSize: queueInfo.queueSize });

    res.status(HTTP_STATUS.ACCEPTED).json({
      status: "accepted",
      message: `${contacts.length} messages queued for sending`,
      queueSize: queueInfo.queueSize,
      campaignId,
      nextAction: "GET /bulk/status to monitor progress"
    });

    // Fire and forget: the response has already been sent.
    bulkSender.processQueue().catch(error => {
      logger.error("Queue processing error", { error: error.message });
    });
  } catch (error) {
    logger.error("Bulk send request error", { error: error.message });
    sendError(res, error, { fallbackStatus: HTTP_STATUS.INTERNAL_SERVER_ERROR, code: ERROR_CODES.INVALID_REQUEST });
  }
}

/**
 * Get bulk send queue status
 * GET /bulk/status
 */
function getBulkStatus(req, res) {
  try {
    res.json({
      queueStatus: bulkSender.getQueueStatus(),
      serverTime: new Date().toISOString()
    });
  } catch (error) {
    logger.error("Status check error", { error: error.message });
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
}

/**
 * Clear queue
 * POST /bulk/clear
 */
function clearBulkQueue(req, res) {
  try {
    const result = bulkSender.clearQueue();
    logger.info("Queue cleared", { removed: result.message });
    res.json({ status: "cleared", ...result });
  } catch (error) {
    logger.error("Clear queue error", { error: error.message });
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
}

/**
 * Create new campaign
 * POST /bulk/campaign/create
 * Body: { name, contacts, metadata?, templateName?, imageUrl? }
 */
async function createCampaign(req, res) {
  try {
    const { name, contacts, metadata, templateName, imageUrl } = req.body || {};

    if (!name || typeof name !== "string" || name.trim().length === 0) {
      return badRequest(res, "Campaign name is required and must be a non-empty string", ERROR_CODES.INVALID_CAMPAIGN);
    }

    if (!Array.isArray(contacts) || contacts.length === 0) {
      return badRequest(res, "contacts array is required and must not be empty", ERROR_CODES.INVALID_CONTACTS);
    }

    const campaign = await bulkSender.saveCampaign(name.trim(), contacts, metadata, { templateName, imageUrl });
    logger.info("Campaign created", { campaignId: campaign.campaignId });

    res.status(HTTP_STATUS.CREATED).json({ status: "created", campaign });
  } catch (error) {
    logger.error("Campaign creation error", { error: error.message });
    sendError(res, error, { fallbackStatus: HTTP_STATUS.INTERNAL_SERVER_ERROR, code: ERROR_CODES.INVALID_REQUEST });
  }
}

/**
 * Get campaign details
 * GET /bulk/campaign/:campaignId
 */
async function getCampaign(req, res) {
  try {
    const { campaignId } = req.params;

    if (!campaignId) {
      return badRequest(res, "Campaign ID is required", ERROR_CODES.INVALID_REQUEST);
    }

    const campaign = await bulkSender.getCampaignDetails(campaignId);
    res.json({ campaign });
  } catch (error) {
    logger.error("Campaign fetch error", { campaignId: req.params.campaignId, error: error.message });
    sendError(res, error, { fallbackStatus: HTTP_STATUS.INTERNAL_SERVER_ERROR, code: ERROR_CODES.INVALID_REQUEST });
  }
}

/**
 * Send campaign to all contacts. Responds once the run has finished.
 * POST /bulk/campaign/:campaignId/send
 */
async function sendCampaign(req, res) {
  try {
    const { campaignId } = req.params;

    if (!campaignId) {
      return badRequest(res, "Campaign ID is required", ERROR_CODES.INVALID_REQUEST);
    }

    const result = await bulkSender.sendCampaign(campaignId);
    logger.info("Campaign send finished", { campaignId });

    res.status(HTTP_STATUS.ACCEPTED).json({
      status: "processing",
      ...result,
      message: "Campaign is being processed. Check status using campaign ID."
    });
  } catch (error) {
    logger.error("Campaign send error", { campaignId: req.params.campaignId, error: error.message });
    sendError(res, error, { fallbackStatus: HTTP_STATUS.INTERNAL_SERVER_ERROR, code: ERROR_CODES.INVALID_REQUEST });
  }
}

/**
 * Quick test send - single message to test the template
 * POST /bulk/test
 * Body: { phone, bodyParams?, templateName?, imageUrl? }
 */
async function testSend(req, res) {
  try {
    const { phone, bodyParams, templateName, imageUrl } = req.body || {};

    if (!phone) {
      return badRequest(res, "phone is required", ERROR_CODES.INVALID_PHONE);
    }

    logger.info("Test message send requested");
    const result = await bulkSender.sendTemplateMessage(phone, bodyParams, { templateName, imageUrl });

    if (result.success) {
      res.status(HTTP_STATUS.OK).json({
        status: "success",
        message: "Test message sent successfully",
        result
      });
    } else {
      res.status(HTTP_STATUS.BAD_REQUEST).json({
        status: "failed",
        message: "Failed to send test message",
        result
      });
    }
  } catch (error) {
    logger.error("Test send error", { error: error.message });
    sendError(res, error, { fallbackStatus: HTTP_STATUS.INTERNAL_SERVER_ERROR, code: ERROR_CODES.SEND_FAILED });
  }
}

module.exports = {
  sendBulkMessages,
  getBulkStatus,
  clearBulkQueue,
  createCampaign,
  getCampaign,
  sendCampaign,
  testSend
};
