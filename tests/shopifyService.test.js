const { test } = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const { addOrderTag } = require("../services/shopifyService");

const shopifyEnvKeys = [
  "SHOPIFY_ACCESS_TOKEN",
  "SHOPIFY_CLIENT_ID",
  "SHOPIFY_CLIENT_SECRET",
  "SHOPIFY_STORE_DOMAIN"
];

function restoreEnvironment(t) {
  const previous = Object.fromEntries(
    shopifyEnvKeys.map(key => [key, process.env[key]])
  );

  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });
}

test("adds COD tags to Shopify orders with the configured store and token", async t => {
  restoreEnvironment(t);
  const originalPost = axios.post;
  t.after(() => {
    axios.post = originalPost;
  });

  process.env.SHOPIFY_ACCESS_TOKEN = "test-token";
  process.env.SHOPIFY_STORE_DOMAIN = "example.myshopify.com";

  let request;
  axios.post = async (...args) => {
    request = args;
    return {
      data: {
        data: {
          tagsAdd: {
            node: { id: "gid://shopify/Order/123" },
            userErrors: []
          }
        }
      }
    };
  };

  await addOrderTag("123", "COD Confirmed");

  assert.equal(
    request[0],
    "https://example.myshopify.com/admin/api/2026-07/graphql.json"
  );
  assert.equal(request[1].variables.id, "gid://shopify/Order/123");
  assert.deepEqual(request[1].variables.tags, ["COD Confirmed"]);
  assert.equal(request[2].headers["X-Shopify-Access-Token"], "test-token");
});

test("requires the Shopify store domain even when a token is configured", async t => {
  restoreEnvironment(t);
  const originalPost = axios.post;
  t.after(() => {
    axios.post = originalPost;
  });

  process.env.SHOPIFY_ACCESS_TOKEN = "test-token";
  delete process.env.SHOPIFY_STORE_DOMAIN;
  axios.post = async () => {
    throw new Error("Shopify should not be called without a store domain");
  };

  await assert.rejects(
    addOrderTag("123", "COD Confirmed"),
    /SHOPIFY_STORE_DOMAIN is missing/
  );
});
