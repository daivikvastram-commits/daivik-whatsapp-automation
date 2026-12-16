const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizePhone, isValidWhatsAppNumber } = require("../utils/phone");

test("normalizes local, leading-zero and formatted numbers to country-coded digits", () => {
  assert.equal(normalizePhone("7827284932"), "917827284932");
  assert.equal(normalizePhone("07827284932"), "917827284932");
  assert.equal(normalizePhone("+91 78272 84932"), "917827284932");
  assert.equal(normalizePhone("917827284932"), "917827284932");
});

test("handles missing input without throwing", () => {
  assert.equal(normalizePhone(undefined), "");
  assert.equal(normalizePhone(null), "");
});

test("validates WhatsApp number length", () => {
  assert.equal(isValidWhatsAppNumber("917827284932"), true);
  assert.equal(isValidWhatsAppNumber("12345"), false);
  assert.equal(isValidWhatsAppNumber("1".repeat(16)), false);
});
