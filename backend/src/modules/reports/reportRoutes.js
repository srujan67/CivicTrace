const express = require('express');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const { requireAuth, requireRole } = require('../../middleware/auth');
const { upload, processImage } = require('../media/upload');
const storage = require('../media/storage');
const reports = require('./reportService');
const observationRoutes = require('../events/observationRoutes');

const router = express.Router();
const reportLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false });

const createSchema = z.object({
  category: z.enum(['Pothole', 'Streetlight', 'Garbage', 'Water', 'Footpath', 'Other']),
  title: z.string().trim().min(5).max(120),
  description: z.string().trim().min(10).max(2000),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180)
});

const reviewLinkSchema = z.object({
  review_status: z.enum(['confirmed', 'rejected']),
  relation_type: z.enum(['duplicate', 'recurrence']).optional()
});

const withdrawSchema = z.object({
  reason: z.string().trim().max(255).optional()
});

const moderateSchema = z.object({
  action: z.enum(['hide', 'unhide']),
  reason: z.string().trim().max(255).optional()
});

router.use('/:id/observations', observationRoutes);

router.post('/', requireAuth, reportLimit, upload.array('photos', 5), async (req, res, next) => {
  const saved = [];
  try {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      const err = new Error('Please check the report fields');
      err.status = 400; err.code = 'VALIDATION_ERROR'; err.details = parsed.error.flatten(); throw err;
    }
    if (!req.files?.length) {
      const err = new Error('At least one photograph is required');
      err.status = 400; err.code = 'VALIDATION_ERROR'; throw err;
    }
    for (const file of req.files) {
      const image = await processImage(file.buffer);
      const url = await storage.save(image.processed, image.filename);
      saved.push({ url });
    }
    const report = await reports.createReport(
      { ...parsed.data, userId: req.session.user.id, domain: 'civic' },
      saved
    );
    res.status(201).json({ success: true, data: { report } });
  } catch (err) {
    await Promise.all(saved.map(file => storage.remove(file.url)));
    next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
    const data = await reports.listReports({
      page,
      limit,
      category: req.query.category,
      domain: req.query.domain || 'civic',
      sort: req.query.sort,
      status: req.query.status
    });
    res.json({ success: true, data });
  } catch (e) { next(e); }
});

router.get('/solved', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
    const data = await reports.solvedReports({
      page,
      limit,
      category: req.query.category,
      search: req.query.search
    });
    res.json({ success: true, data });
  } catch (e) { next(e); }
});

router.get('/map', async (req, res, next) => {
  try {
    const rows = await reports.mapReports({ category: req.query.category });
    res.json({ success: true, data: { reports: rows } });
  } catch (e) { next(e); }
});

router.get('/profile/me', requireAuth, async (req, res, next) => {
  try {
    const rows = await reports.profileReports(req.session.user.id);
    res.json({ success: true, data: { reports: rows } });
  } catch (e) { next(e); }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) {
      const err = new Error('Report not found'); err.status = 404; err.code = 'NOT_FOUND'; throw err;
    }
    res.set('Cache-Control', 'no-store');
    const report = await reports.getReport(req.params.id, req.session?.user?.id || null);
    if (!report) {
      const err = new Error('Report not found'); err.status = 404; err.code = 'NOT_FOUND'; throw err;
    }
    res.json({ success: true, data: { report } });
  } catch (e) { next(e); }
});

router.patch('/:id/links/:linkId', requireAuth, async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id) || !/^\d+$/.test(req.params.linkId)) {
      const err = new Error('Link not found'); err.status = 404; err.code = 'NOT_FOUND'; throw err;
    }
    const parsed = reviewLinkSchema.safeParse(req.body || {});
    if (!parsed.success) {
      const err = new Error('Invalid link review parameters');
      err.status = 400; err.code = 'VALIDATION_ERROR'; err.details = parsed.error.flatten(); throw err;
    }
    const report = await reports.reviewReportLink({
      reportId: Number(req.params.id),
      linkId: Number(req.params.linkId),
      userId: req.session.user.id,
      reviewStatus: parsed.data.review_status,
      relationType: parsed.data.relation_type
    });
    res.json({ success: true, data: { report } });
  } catch (e) { next(e); }
});

router.post('/:id/withdraw', requireAuth, async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) {
      const err = new Error('Report not found'); err.status = 404; err.code = 'NOT_FOUND'; throw err;
    }
    const parsed = withdrawSchema.safeParse(req.body || {});
    if (!parsed.success) {
      const err = new Error('Invalid withdrawal reason');
      err.status = 400; err.code = 'VALIDATION_ERROR'; err.details = parsed.error.flatten(); throw err;
    }
    const result = await reports.withdrawReport({
      reportId: Number(req.params.id),
      userId: req.session.user.id,
      reason: parsed.data.reason
    });
    res.json({ success: true, data: result });
  } catch (e) { next(e); }
});

router.post('/:id/moderate', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) {
      const err = new Error('Report not found'); err.status = 404; err.code = 'NOT_FOUND'; throw err;
    }
    const parsed = moderateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      const err = new Error('Invalid moderation parameters');
      err.status = 400; err.code = 'VALIDATION_ERROR'; err.details = parsed.error.flatten(); throw err;
    }
    const result = await reports.moderateReport({
      reportId: Number(req.params.id),
      moderatorId: req.session.user.id,
      action: parsed.data.action,
      reason: parsed.data.reason
    });
    res.json({ success: true, data: result });
  } catch (e) { next(e); }
});

module.exports = router;
