const axios = require("axios");
const { getFirestore } = require("firebase-admin/firestore");
const logger = require("../utils/logger");
const CONSTANTS = require("../utils/constants");
const { httpError } = require("../utils/httpError");
const { normalizePhone, isValidWhatsAppNumber } = require("../utils/phone");
const { messagesUrl, requestOptions } = require("../utils/whatsappApi");
const {
  resolveTemplateOptions,
  prepareTemplateContacts,
  invalidTemplateRequest,
  TEMPLATES_WITH_BODY_PARAMS
} = require("../utils/bulkTemplate");

const db = getFirestore();
const { CAMPAIGNS, CONTACTS } = CONSTANTS.FIREBASE;

/** Normalize and validate a recipient, throwing if it cannot be a WhatsApp number. */
function toValidRecipient(phone) {
  const value = normalizePhone(phone);
  if (!isValidWhatsAppNumber(value)) {
    throw new Error(`Invalid phone number: ${phone} (formatted as ${value})`);
  }
  return value;
}

function conflict(message) {
  return httpError(CONSTANTS.HTTP_STATUS.CONFLICT, message);
}

/**
 * Bulk WhatsApp message sender: in-memory queue, rate limiting, and campaign persistence.
 * Campaign sends are serialized with the shared queue so only one run is in flight.
 */
class BulkWhatsappSender {
  constructor() {
    this.queue = [];
    this.isProcessing = false;
    this.campaignInProgress = false;
    this.rateLimit = CONSTANTS.WHATSAPP.RATE_LIMIT;
    this.processingDelay = 1000 / this.rateLimit;
    this.validateEnvironment();
  }

  validateEnvironment() {
    const missingVars = CONSTANTS.REQUIRED_ENV_VARS.filter(
      varName => !process.env[varName]
    );

    if (missingVars.length > 0) {
      throw new Error(
        `Missing required environment variables: ${missingVars.join(", ")}`
      );
    }
  }

  /** Send a Mata Rani template. Kept for backwards compatibility; body params are ignored. */
  async sendMataRaniTemplate(to, bodyParams = []) {
    return this.sendTemplateMessage(to, bodyParams);
  }

  /**
   * Send one template message. Never throws for send failures: returns
   * `{ success: false, error }` so a batch can continue. Validation errors do throw.
   */
  async sendTemplateMessage(to, bodyParams = [], options = {}) {
    const { templateName, imageUrl } = resolveTemplateOptions(options);
    if (!Array.isArray(bodyParams)) {
      throw invalidTemplateRequest("bodyParams must be an array");
    }
    const recipient = toValidRecipient(to);

    const components = [
      {
        type: "header",
        parameters: [{ type: "image", image: { link: imageUrl } }]
      }
    ];

    // Mata Rani stays image-only; templates with body variables get them appended.
    if (TEMPLATES_WITH_BODY_PARAMS.has(templateName) && bodyParams.length) {
      components.push({
        type: "body",
        parameters: bodyParams.map(value => ({ type: "text", text: String(value) }))
      });
    }

    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "template",
      template: {
        name: templateName,
        language: { code: "en" },
        components
      }
    };

    try {
      const response = await axios.post(messagesUrl(), payload, requestOptions());
      const messageId = response.data.messages?.[0]?.id;

      logger.info("Template message accepted by Meta", { templateName, messageId });

      return {
        success: true,
        phone: recipient,
        templateName,
        messageId,
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      const errorMessage = error.response?.data?.error?.message || error.message || "Unknown error";

      logger.error("Message send failed", {
        templateName,
        error: errorMessage,
        code: error.response?.data?.error?.code
      });

      return {
        success: false,
        phone: recipient,
        templateName,
        error: errorMessage,
        timestamp: new Date().toISOString()
      };
    }
  }

  addToQueue(phone, bodyParams = [], options = {}) {
    const templateOptions = resolveTemplateOptions(options);
    this.queue.push({
      phone,
      bodyParams,
      ...templateOptions,
      status: "pending",
      addedAt: new Date().toISOString()
    });

    return {
      queueSize: this.queue.length,
      message: `Phone ${phone} added to queue`
    };
  }

  addBatchToQueue(contacts, options = {}) {
    if (!Array.isArray(contacts)) {
      throw new Error("Contacts must be an array");
    }

    const preparedContacts = prepareTemplateContacts(contacts, options);
    preparedContacts.forEach(contact => {
      this.addToQueue(contact.phone, contact.bodyParams, contact);
    });

    return {
      queueSize: this.queue.length,
      message: `${contacts.length} contacts added to queue`
    };
  }

  /**
   * Drain the queue, one message per rate-limit interval.
   * Returns undefined if a run is already in progress.
   * @param {function} [onProgress] - Called after each message with running totals
   */
  async processQueue(onProgress) {
    if (this.isProcessing) {
      logger.warn("Queue already processing");
      return undefined;
    }

    this.isProcessing = true;
    const results = {
      sent: 0,
      failed: 0,
      total: this.queue.length,
      details: []
    };

    logger.info("Bulk send started", { total: this.queue.length });

    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift();

        try {
          const result = await this.sendTemplateMessage(job.phone, job.bodyParams, job);

          if (result.success) {
            results.sent++;
            job.status = "sent";
          } else {
            results.failed++;
            job.status = "failed";
            job.error = result.error;
          }

          results.details.push(result);
        } catch (error) {
          results.failed++;
          job.status = "error";
          job.error = error.message;
          results.details.push({
            success: false,
            phone: job.phone,
            templateName: job.templateName,
            error: error.message,
            timestamp: new Date().toISOString()
          });

          logger.error("Queue job failed", { error: error.message });
        }

        if (onProgress) {
          onProgress({
            processed: results.sent + results.failed,
            total: results.total,
            sent: results.sent,
            failed: results.failed
          });
        }

        await this.delay(this.processingDelay);
      }
    } finally {
      this.isProcessing = false;
    }

    logger.info("Bulk send completed", {
      sent: results.sent,
      failed: results.failed,
      total: results.total
    });

    return results;
  }

  getQueueStatus() {
    return {
      queueSize: this.queue.length,
      isProcessing: this.isProcessing,
      queue: this.queue.map(job => ({
        phone: job.phone,
        status: job.status,
        addedAt: job.addedAt
      }))
    };
  }

  clearQueue() {
    const count = this.queue.length;
    this.queue = [];
    return { message: `Cleared ${count} messages from queue` };
  }

  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Persist a campaign and its contacts in Firestore.
   * @returns {Promise<object>} Campaign summary including the new campaignId
   */
  async saveCampaign(campaignName, contacts, metadata = {}, options = {}) {
    if (!campaignName) {
      throw new Error("Campaign name is required");
    }

    if (!Array.isArray(contacts) || contacts.length === 0) {
      throw new Error("Contacts must be a non-empty array");
    }

    const templateOptions = resolveTemplateOptions(options);
    const preparedContacts = prepareTemplateContacts(contacts, templateOptions);
    const now = new Date().toISOString();
    const campaign = {
      name: campaignName,
      ...templateOptions,
      totalContacts: contacts.length,
      status: "pending",
      metadata,
      createdAt: now,
      updatedAt: now,
      results: { sent: 0, failed: 0, total: 0 }
    };

    try {
      const docRef = await db.collection(CAMPAIGNS).add(campaign);

      for (let offset = 0; offset < preparedContacts.length; offset += CONSTANTS.FIREBASE.BATCH_SIZE) {
        const batch = db.batch();
        preparedContacts.slice(offset, offset + CONSTANTS.FIREBASE.BATCH_SIZE).forEach(contact => {
          const contactRef = db.collection(CAMPAIGNS).doc(docRef.id).collection(CONTACTS).doc();
          batch.set(contactRef, {
            phone: contact.phone,
            bodyParams: contact.bodyParams,
            templateName: contact.templateName,
            imageUrl: contact.imageUrl,
            status: "pending",
            createdAt: new Date().toISOString()
          });
        });
        await batch.commit();
      }

      logger.info("Campaign saved", { campaignId: docRef.id, name: campaignName });

      return {
        campaignId: docRef.id,
        name: campaignName,
        ...templateOptions,
        totalContacts: contacts.length,
        status: "ready"
      };
    } catch (error) {
      logger.error("Campaign save failed", { name: campaignName, error: error.message });
      throw error;
    }
  }

  /**
   * @throws {Error} with status 404 when the campaign does not exist
   */
  async getCampaignDetails(campaignId) {
    try {
      const campaign = await db.collection(CAMPAIGNS).doc(campaignId).get();

      if (!campaign.exists) {
        throw httpError(CONSTANTS.HTTP_STATUS.NOT_FOUND, "Campaign not found", CONSTANTS.ERROR_CODES.CAMPAIGN_NOT_FOUND);
      }

      const contacts = await db.collection(CAMPAIGNS).doc(campaignId).collection(CONTACTS).get();

      logger.debug("Campaign details fetched", { campaignId });

      return {
        ...campaign.data(),
        campaignId,
        contactCount: contacts.size,
        contacts: contacts.docs.map(doc => ({ id: doc.id, ...doc.data() }))
      };
    } catch (error) {
      logger.error("Campaign fetch failed", { campaignId, error: error.message });
      throw error;
    }
  }

  /**
   * Send a campaign to all of its contacts and wait for the run to finish.
   *
   * A synchronous reservation flag guards against concurrent sends: two requests
   * that both pass the busy check before either awaits would otherwise enqueue
   * the same contacts twice.
   *
   * @returns {Promise<{campaignId: string, results: object}>}
   */
  async sendCampaign(campaignId, onProgress) {
    if (this.campaignInProgress || this.isProcessing || this.queue.length > 0) {
      throw conflict("Wait for the current message queue to finish before sending a campaign");
    }
    this.campaignInProgress = true;

    try {
      const campaign = await this.getCampaignDetails(campaignId);

      // A "processing" campaign may have been partially sent; resending could duplicate messages.
      if (campaign.status === "completed" || campaign.status === "processing") {
        throw conflict(`Campaign already ${campaign.status}`);
      }

      const campaignRef = db.collection(CAMPAIGNS).doc(campaignId);
      await campaignRef.update({
        status: "processing",
        startedAt: new Date().toISOString()
      });

      this.addBatchToQueue(campaign.contacts, {
        templateName: campaign.templateName,
        imageUrl: campaign.imageUrl
      });
      const results = await this.processQueue(onProgress);

      await campaignRef.update({
        status: "completed",
        results,
        completedAt: new Date().toISOString()
      });

      logger.info("Campaign send completed", { campaignId, sent: results.sent, failed: results.failed });

      return { campaignId, results };
    } catch (error) {
      logger.error("Campaign send failed", { campaignId, error: error.message });
      throw error;
    } finally {
      this.campaignInProgress = false;
    }
  }
}

// Export singleton instance
module.exports = new BulkWhatsappSender();
