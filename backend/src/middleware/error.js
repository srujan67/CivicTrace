function notFound(req, res) {
  res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const status = err.status || 500;
  const code = err.code || (status === 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');
  res.status(status).json({
    success: false,
    error: { code, message: status === 500 ? 'An unexpected server error occurred' : err.message },
    ...(process.env.NODE_ENV !== 'production' && err.details ? { details: err.details } : {})
  });
}

module.exports = { notFound, errorHandler };
