const test = require("node:test");
const assert = require("node:assert/strict");
const {
  extractTrackingDetails,
  trackingTemplateParams,
  trackingTemplateName
} = require("../utils/tracking");

const DTDC_URL = "https://www.dtdc.com/track-your-shipment/?awb=7X122730674";

test("reads tracking number, URL and courier from a Shopify fulfillment", () => {
  const details = extractTrackingDetails({
    tracking_company: "DTDC",
    tracking_numbers: ["7X122730674"],
    tracking_urls: [DTDC_URL]
  });

  assert.deepEqual(details, {
    trackingNumber: "7X122730674",
    trackingUrl: DTDC_URL,
    company: "DTDC"
  });
});

test("falls back to singular tracking fields", () => {
  const details = extractTrackingDetails({
    tracking_number: "7X122730674",
    tracking_url: DTDC_URL
  });

  assert.equal(details.trackingNumber, "7X122730674");
  assert.equal(details.trackingUrl, DTDC_URL);
});

test("joins multiple parcels and supplies a URL fallback when none is given", () => {
  const details = extractTrackingDetails({
    tracking_numbers: ["7X122730674", "7X122730675"],
    tracking_urls: []
  });

  assert.equal(details.trackingNumber, "7X122730674, 7X122730675");
  assert.equal(details.trackingUrl, "Please contact us for your tracking link");
});

test("builds template parameters in the order the template expects", () => {
  const params = trackingTemplateParams({
    customerName: "Asha",
    orderName: "#1001",
    trackingNumber: "7X122730674",
    trackingUrl: DTDC_URL
  });

  assert.deepEqual(params, ["Asha", "#1001", "7X122730674", DTDC_URL]);
});

test("uses the default template name unless overridden", t => {
  const previous = process.env.TRACKING_TEMPLATE_NAME;
  t.after(() => {
    if (previous === undefined) delete process.env.TRACKING_TEMPLATE_NAME;
    else process.env.TRACKING_TEMPLATE_NAME = previous;
  });

  delete process.env.TRACKING_TEMPLATE_NAME;
  assert.equal(trackingTemplateName(), "order_tracking_update");

  process.env.TRACKING_TEMPLATE_NAME = "custom_tracking";
  assert.equal(trackingTemplateName(), "custom_tracking");
});
