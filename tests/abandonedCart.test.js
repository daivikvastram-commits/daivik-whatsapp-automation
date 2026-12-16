const test = require("node:test");
const assert = require("node:assert/strict");
const {
  abandonedCartConfig,
  extractCheckoutDetails,
  reminderTemplateParams,
  checkoutButtonSuffix,
  DEFAULT_TEMPLATE
} = require("../utils/abandonedCart");

test("extracts recovery details from a Shopify checkout payload", () => {
  const details = extractCheckoutDetails({
    token: "abc123",
    phone: "+91 78272 84932",
    abandoned_checkout_url: "https://daivikvastram.com/123/checkouts/abc123/recover",
    shipping_address: { first_name: "Riya" },
    line_items: [{ title: "Laddu Gopal Dress" }]
  });

  assert.deepEqual(details, {
    token: "abc123",
    phone: "917827284932",
    customerName: "Riya",
    productName: "Laddu Gopal Dress",
    checkoutUrl: "https://daivikvastram.com/123/checkouts/abc123/recover",
    completed: false
  });
});


test("falls back to nested phone fields and default names", () => {
  const details = extractCheckoutDetails({
    token: "t1",
    customer: { phone: "07827284932" }
  });

  assert.equal(details.phone, "917827284932");
  assert.equal(details.customerName, "Customer");
  assert.equal(details.productName, "your selected items");
});

test("reports a missing phone as empty and a completed checkout as completed", () => {
  const details = extractCheckoutDetails({ token: "t2", completed_at: "2026-12-17T10:00:00Z" });

  assert.equal(details.phone, "");
  assert.equal(details.completed, true);
});

test("handles a missing payload without throwing", () => {
  const details = extractCheckoutDetails();

  assert.equal(details.token, "");
  assert.equal(details.phone, "");
});

test("builds body params in template order: name, product", () => {
  assert.deepEqual(
    reminderTemplateParams({ customerName: "Riya", productName: "Laddu Gopal Dress" }),
    ["Riya", "Laddu Gopal Dress"]
  );
});

test("takes the button suffix from the checkout link, or null off-domain", () => {
  assert.equal(
    checkoutButtonSuffix("https://daivikvastram.com/123/checkouts/abc123/recover?key=k1"),
    "123/checkouts/abc123/recover?key=k1"
  );
  assert.equal(checkoutButtonSuffix("https://other-shop.myshopify.com/123/recover"), null);
  assert.equal(checkoutButtonSuffix(""), null);
});

test("uses default config and honours environment overrides", () => {
  const saved = { ...process.env };
  try {
    delete process.env.ABANDONED_CART_TEMPLATE_NAME;
    delete process.env.ABANDONED_CART_DELAY_MINUTES;
    delete process.env.ABANDONED_CART_BATCH_SIZE;

    let config = abandonedCartConfig();
    assert.equal(config.templateName, DEFAULT_TEMPLATE);
    assert.equal(config.delayMs, 60 * 60 * 1000);
    assert.equal(config.batchSize, 50);

    process.env.ABANDONED_CART_TEMPLATE_NAME = "my_template";
    process.env.ABANDONED_CART_DELAY_MINUTES = "30";
    process.env.ABANDONED_CART_BATCH_SIZE = "not-a-number";

    config = abandonedCartConfig();
    assert.equal(config.templateName, "my_template");
    assert.equal(config.delayMs, 30 * 60 * 1000);
    assert.equal(config.batchSize, 50);
  } finally {
    process.env = saved;
  }
});
