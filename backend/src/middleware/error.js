function safeCode(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_]+$/.test(value) ? value : undefined;
}

function notFound(req, res) {
  res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const uploadError = ['LIMIT_FILE_SIZE', 'LIMIT_FILE_COUNT', 'LIMIT_UNEXPECTED_FILE'].includes(err.code);
  if (uploadError && !err.status) err.status = 400;
  const status = err.status || 500;
  const code = err.code || (status === 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');
  if (status >= 500) {
    console.error(JSON.stringify({
      level: 'error',
      event: 'http_request_failed',
      requestId: req.requestId,
      method: req.method,
      route: req.route?.path,
      status,
      code: safeCode(code),
      errorName: safeCode(err.name),
      databaseCode: safeCode(err.code),
      databaseErrno: Number.isInteger(err.errno) ? err.errno : undefined,
      databaseState: safeCode(err.sqlState)
    }));
  }
  res.status(status).json({
    success: false,
    error: { code, message: status === 500 ? 'An unexpected server error occurred' : err.message },
    ...(process.env.NODE_ENV !== 'production' && err.details ? { details: err.details } : {})
  });
}

module.exports = { notFound, errorHandler };
