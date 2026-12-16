const CONSTANTS = require("./constants");

/**
 * Normalize a phone number to WhatsApp format: digits only, with the
 * India country code (91) added for local 10-digit and leading-zero numbers.
 * Does not validate; use isValidWhatsAppNumber for that.
 */
function normalizePhone(phone) {
  let value = String(phone ?? "").replace(/\D/g, "");

  if (value.startsWith("0")) {
    value = `91${value.slice(1)}`;
  }

  if (value.length === 10) {
    value = `91${value}`;
  }

  return value;
}

function isValidWhatsAppNumber(value) {
  return value.length >= CONSTANTS.WHATSAPP.MIN_PHONE_LENGTH &&
    value.length <= CONSTANTS.WHATSAPP.MAX_PHONE_LENGTH;
}

module.exports = { normalizePhone, isValidWhatsAppNumber };
