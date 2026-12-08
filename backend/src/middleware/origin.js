function originGuard(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const allowed = (process.env.FRONTEND_ORIGIN || 'http://localhost:5173').split(',').map(v => v.trim());
  const origin = req.get('origin');
  if (!origin) return next();
  if (!allowed.includes(origin)) {
    return res.status(403).json({ success: false, error: { code: 'INVALID_ORIGIN', message: 'Request origin is not allowed' } });
  }
  next();
}

module.exports = originGuard;
