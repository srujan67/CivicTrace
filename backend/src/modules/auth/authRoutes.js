const express = require('express');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const auth = require('./authService');

const router = express.Router();
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false });
const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(72)
});
const loginSchema = z.object({ email: z.string().trim().email(), password: z.string().min(1).max(72) });

function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const err = new Error('Please check the submitted fields');
      err.status = 400; err.code = 'VALIDATION_ERROR';
      err.details = result.error.flatten();
      return next(err);
    }
    req.validated = result.data;
    next();
  };
}

router.post('/register', authLimit, validate(registerSchema), async (req, res, next) => {
  try {
    const user = await auth.register(req.validated);
    req.session.user = user;
    res.status(201).json({ success: true, data: { user } });
  } catch (e) { next(e); }
});

router.post('/login', authLimit, validate(loginSchema), async (req, res, next) => {
  try {
    const user = await auth.login(req.validated);
    req.session.user = user;
    res.json({ success: true, data: { user } });
  } catch (e) { next(e); }
});

router.post('/logout', (req, res, next) => {
  req.session.destroy(err => err ? next(err) : res.json({ success: true, data: null }));
});

router.get('/me', (req, res) => {
  res.json({ success: true, data: { user: req.session?.user || null } });
});

module.exports = router;
