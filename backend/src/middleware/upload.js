const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const UPLOAD_DIR = path.resolve(__dirname, '../../uploads/covers');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_MIMES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024, // 2 MB
    files: 1,
  },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIMES.has(file.mimetype)) {
      const err = new Error('Tipo de ficheiro não permitido. Use apenas JPG, PNG ou WEBP.');
      err.status = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

function detectImageTypeByMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function saveValidatedCover(file) {
  if (!file || !file.buffer) {
    const err = new Error('Nenhum ficheiro enviado.');
    err.status = 400;
    throw err;
  }

  const realExt = detectImageTypeByMagicBytes(file.buffer);
  const mimeExt = ALLOWED_MIMES.get(file.mimetype);

  if (!realExt || (mimeExt !== realExt && !(mimeExt === 'jpg' && realExt === 'jpg'))) {
    const err = new Error('Conteúdo do ficheiro inválido ou incompatível com imagem JPG/PNG/WEBP.');
    err.status = 400;
    throw err;
  }

  const filename = `${crypto.randomUUID()}.${realExt}`;
  const fullPath = path.join(UPLOAD_DIR, filename);
  fs.writeFileSync(fullPath, file.buffer);
  return `/uploads/covers/${filename}`;
}

module.exports = {
  UPLOAD_DIR,
  upload,
  saveValidatedCover,
  detectImageTypeByMagicBytes,
};
