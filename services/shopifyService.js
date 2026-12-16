const axios = require("axios");
const logger = require("../utils/logger");

const SHOPIFY_API_VERSION = "2026-07";
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;
const DEFAULT_TOKEN_TTL_SECONDS = 86400;

let cachedToken = null;
let tokenExpiresAt = 0;

/**
 * Resolve an Admin API access token: a configured static token, or a
 * client-credentials token that is cached until shortly before it expires.
 */
async function getShopifyAccessToken() {
  const directToken = process.env.SHOPIFY_ACCESS_TOKEN;

  if (directToken) {
    return directToken;
  }

  if (cachedToken && Date.now() < tokenExpiresAt - TOKEN_REFRESH_MARGIN_MS) {
    return cachedToken;
  }

  const clientId = process.env.SHOPIFY_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;
  const shopDomain = process.env.SHOPIFY_STORE_DOMAIN;

  if (!clientId) {
    throw new Error("SHOPIFY_CLIENT_ID is missing");
  }

  if (!clientSecret) {
    throw new Error("SHOPIFY_CLIENT_SECRET is missing");
  }

  if (!shopDomain) {
    throw new Error("SHOPIFY_STORE_DOMAIN is missing");
  }

  const response = await axios.post(
    `https://${shopDomain}/admin/oauth/access_token`,
    {
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret
    },
    {
      headers: { "Content-Type": "application/json" }
    }
  );

  if (!response.data?.access_token) {
    throw new Error("Shopify access token was not returned");
  }

  const expiresIn = Number(response.data.expires_in) || DEFAULT_TOKEN_TTL_SECONDS;
  cachedToken = response.data.access_token;
  tokenExpiresAt = Date.now() + expiresIn * 1000;

  logger.info("Shopify access token generated");

  return cachedToken;
}

async function shopifyGraphQL(query, variables = {}) {
  const shopDomain = process.env.SHOPIFY_STORE_DOMAIN;
  if (!shopDomain) {
    throw new Error("SHOPIFY_STORE_DOMAIN is missing");
  }

  const token = await getShopifyAccessToken();

  const response = await axios.post(
    `https://${shopDomain}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
    { query, variables },
    {
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": token
      }
    }
  );

  if (response.data?.errors?.length) {
    throw new Error(response.data.errors.map(error => error.message).join(", "));
  }

  return response.data?.data || {};
}

const TAGS_ADD_MUTATION = `
  mutation addTags($id: ID!, $tags: [String!]!) {
    tagsAdd(id: $id, tags: $tags) {
      node {
        id
      }
      userErrors {
        field
        message
      }
    }
  }
`;

/**
 * Add a tag to a Shopify order.
 * @param {string|number} shopifyOrderId - Numeric order ID or a full `gid://shopify/Order/...` ID
 * @param {string} tag
 */
async function addOrderTag(shopifyOrderId, tag) {
  if (!shopifyOrderId) {
    throw new Error("Shopify Order ID is missing");
  }

  const orderGid = String(shopifyOrderId).startsWith("gid://")
    ? String(shopifyOrderId)
    : `gid://shopify/Order/${shopifyOrderId}`;

  const data = await shopifyGraphQL(TAGS_ADD_MUTATION, { id: orderGid, tags: [tag] });

  if (!data.tagsAdd) {
    throw new Error("Shopify did not return a tagsAdd response");
  }

  const userErrors = data.tagsAdd.userErrors || [];
  if (userErrors.length) {
    throw new Error(userErrors.map(error => error.message).join(", "));
  }

  logger.info("Shopify tag added", { tag, shopifyOrderId: String(shopifyOrderId) });

  return data.tagsAdd;
}

module.exports = {
  getShopifyAccessToken,
  shopifyGraphQL,
  addOrderTag
};
