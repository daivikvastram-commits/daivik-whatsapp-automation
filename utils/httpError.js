/**
 * Build an Error that carries an HTTP status (and optional code).
 * Route handlers read `error.status` to choose the response code.
 */
function httpError(status, message, code) {
  const error = new Error(message);
  error.status = status;
  if (code) {
    error.code = code;
  }
  return error;
}

module.exports = { httpError };
