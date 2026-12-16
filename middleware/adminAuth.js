const { timingSafeEqual } = require("node:crypto");

function adminAuth(req, res, next) {
  const expectedToken = process.env.ADMIN_TOKEN;

  if (!expectedToken) {
    return res.status(503).json({
      error: "Admin access is not configured",
      code: "ADMIN_NOT_CONFIGURED"
    });
  }

  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return res.status(401).json({
      error: "Admin authentication required",
      code: "ADMIN_AUTH_REQUIRED"
    });
  }

  const provided = Buffer.from(match[1]);
  const expected = Buffer.from(expectedToken);
  const valid = provided.length === expected.length &&
    timingSafeEqual(provided, expected);

  if (!valid) {
    return res.status(401).json({
      error: "Invalid admin token",
      code: "INVALID_ADMIN_TOKEN"
    });
  }

  return next();
}

module.exports = adminAuth;
