const assert = require("node:assert/strict");
const test = require("node:test");
const adminAuth = require("../middleware/adminAuth");

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

test("admin access fails closed when no token is configured", () => {
  const previous = process.env.ADMIN_TOKEN;
  delete process.env.ADMIN_TOKEN;

  try {
    const res = response();
    let called = false;
    adminAuth({ get: () => "Bearer secret" }, res, () => { called = true; });
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.code, "ADMIN_NOT_CONFIGURED");
    assert.equal(called, false);
  } finally {
    if (previous === undefined) delete process.env.ADMIN_TOKEN;
    else process.env.ADMIN_TOKEN = previous;
  }
});

test("admin access rejects missing or invalid bearer tokens", () => {
  const previous = process.env.ADMIN_TOKEN;
  process.env.ADMIN_TOKEN = "private-token";

  try {
    for (const authorization of ["", "Bearer wrong", "Basic private-token"]) {
      const res = response();
      let called = false;
      adminAuth({ get: () => authorization }, res, () => { called = true; });
      assert.equal(res.statusCode, 401);
      assert.equal(called, false);
    }
  } finally {
    if (previous === undefined) delete process.env.ADMIN_TOKEN;
    else process.env.ADMIN_TOKEN = previous;
  }
});

test("admin access accepts the configured bearer token", () => {
  const previous = process.env.ADMIN_TOKEN;
  process.env.ADMIN_TOKEN = "private-token";

  try {
    const res = response();
    let called = false;
    adminAuth({ get: () => "Bearer private-token" }, res, () => { called = true; });
    assert.equal(res.statusCode, 200);
    assert.equal(called, true);
  } finally {
    if (previous === undefined) delete process.env.ADMIN_TOKEN;
    else process.env.ADMIN_TOKEN = previous;
  }
});
