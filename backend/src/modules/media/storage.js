const fs = require('fs/promises');
const path = require('path');

const uploadDir = path.resolve(__dirname, '../../../uploads');

async function save(buffer, filename) {
  await fs.mkdir(uploadDir, { recursive: true });
  await fs.writeFile(path.join(uploadDir, filename), buffer);
  return `/api/media/${filename}`;
}

async function remove(imageUrl) {
  const filename = path.basename(imageUrl);
  await fs.unlink(path.join(uploadDir, filename)).catch(() => {});
}

module.exports = { save, remove, uploadDir };
