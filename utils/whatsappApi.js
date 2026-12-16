const CONSTANTS = require("./constants");

/**
 * Shared Meta WhatsApp Cloud API request settings.
 * Read from the environment on each call so configuration changes apply without a reload.
 */
function messagesUrl() {
  const version = process.env.META_GRAPH_API_VERSION || CONSTANTS.WHATSAPP.GRAPH_API_VERSION;
  return `https://graph.facebook.com/${version}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
}

function requestOptions() {
  return {
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
      "Content-Type": "application/json"
    },
    timeout: CONSTANTS.WHATSAPP.MESSAGE_TIMEOUT
  };
}

module.exports = { messagesUrl, requestOptions };
