const crypto = require("node:crypto");
const test = require("node:test");
const assert = require("node:assert/strict");
const verifyShopifyWebhook = require("../middleware/shopifyWebhook");

const RAW_BODY = Buffer.from('{"id":123,"name":"#1001"}');

function sign(body, secret) {
  return crypto.createHmac("sha256", secret).update(body).digest("base64");
}

function fakeRequest(headers, rawBody = RAW_BODY) {
  return {
    rawBody,
    get: name => headers[name.toLowerCase()]
  };
}

function fakeResponse() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

function withSecret(t, secret) {
  const keys = ["SHOPIFY_WEBHOOK_SECRET", "SHOPIFY_CLIENT_SECRET"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  delete process.env.SHOPIFY_CLIENT_SECRET;
  process.env.SHOPIFY_WEBHOOK_SECRET = secret;
}

test("accepts a webhook whose HMAC matches the raw body", t => {
  withSecret(t, "shh");
  let called = false;
  const req = fakeRequest({ "x-shopify-hmac-sha256": sign(RAW_BODY, "shh") });
  const res = fakeResponse();

  verifyShopifyWebhook(req, res, () => { called = true; });

  assert.equal(called, true);
  assert.equal(res.statusCode, 200);
});

test("rejects a webhook signed with a different secret", t => {
  withSecret(t, "shh");
  let called = false;
  const req = fakeRequest({ "x-shopify-hmac-sha256": sign(RAW_BODY, "wrong") });
  const res = fakeResponse();

  verifyShopifyWebhook(req, res, () => { called = true; });

  assert.equal(called, false);
  assert.equal(res.statusCode, 401);
});

test("rejects a webhook with a tampered body", t => {
  withSecret(t, "shh");
  let called = false;
  const req = fakeRequest(
    { "x-shopify-hmac-sha256": sign(RAW_BODY, "shh") },
    Buffer.from('{"id":999}')
  );
  const res = fakeResponse();

  verifyShopifyWebhook(req, res, () => { called = true; });

  assert.equal(called, false);
  assert.equal(res.statusCode, 401);
});

test("rejects a webhook with no signature header", t => {
  withSecret(t, "shh");
  const res = fakeResponse();

  verifyShopifyWebhook(fakeRequest({}), res, () => assert.fail("should not pass"));

  assert.equal(res.statusCode, 401);
});
