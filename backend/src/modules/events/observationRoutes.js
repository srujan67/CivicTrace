const express = require('express');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const { requireAuth } = require('../../middleware/auth');
const { upload, processImage } = require('../media/upload');
const storage = require('../media/storage');
const observations = require('./observationService');

const router = express.Router({ mergeParams: true });

const observationLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});

const observationSchema = z.object({
  action: z.enum(['seen_too', 'still_there', 'appears_fixed', 'photo_update']),
  note: z.string().trim().max(500).optional()
});

router.post('/', requireAuth, observationLimit, upload.array('photos', 5), async (req, res, next) => {
  const saved = [];
  try {
    if (!/^\d+$/.test(req.params.id)) {
      const err = new Error('Report not found');
      err.status = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    const parsed = observationSchema.safeParse(req.body || {});
    if (!parsed.success) {
      const err = new Error('Please check the observation fields');
      err.status = 400;
      err.code = 'VALIDATION_ERROR';
      err.details = parsed.error.flatten();
      throw err;
    }

    if (parsed.data.action === 'photo_update' && !req.files?.length) {
      const err = new Error('At least one photograph is required for a photo update');
      err.status = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    if (req.files?.length) {
      for (const file of req.files) {
        const image = await processImage(file.buffer);
        const url = await storage.save(image.processed, image.filename);
        saved.push({ url });
      }
    }

    const report = await observations.recordObservation(
      {
        reportId: Number(req.params.id),
        userId: req.session.user.id,
        action: parsed.data.action,
        note: parsed.data.note
      },
      saved
    );

    res.status(201).json({ success: true, data: { report } });
  } catch (err) {
    await Promise.all(saved.map(file => storage.remove(file.url)));
    next(err);
  }
});

module.exports = router;
