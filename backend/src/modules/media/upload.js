const multer = require('multer');
const path = require('path');
const crypto = require('crypto');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 5 },
  fileFilter: (req, file, cb) => cb(null, true)
});

async function processImage(buffer) {
  const { fileTypeFromBuffer } = await import('file-type');
  const type = await fileTypeFromBuffer(buffer);
  if (!type || !['image/jpeg', 'image/png', 'image/webp'].includes(type.mime)) {
    const err = new Error('Only JPEG, PNG, and WebP photographs are supported');
    err.status = 400; err.code = 'INVALID_IMAGE'; throw err;
  }
  const sharp = require('sharp');
  const filename = `${crypto.randomUUID()}.webp`;
  const processed = await sharp(buffer).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  return { filename, processed };
}

module.exports = { upload, processImage };
