// Images are kept in MongoDB (collection `uploads`) so they survive redeploys on hosts with ephemeral disks (Render free tier).
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config');
const { Upload } = require('../models');
const { ApiError } = require('../utils/helpers');

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const upload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: config.uploads.maxBytes, files: config.uploads.maxFiles },
  fileFilter: (req, f, cb) => (EXT[f.mimetype] ? cb(null, true) : cb(new ApiError(400, 'Only JPEG, PNG or WebP images are allowed.'))),
});
function sniff(file) {   // verify magic bytes, not just the client-supplied mimetype
  const b = file.buffer;
  if (!b || b.length < 12) return false;
  if (file.mimetype === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8;
  if (file.mimetype === 'image/png') return b.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  if (file.mimetype === 'image/webp') return b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP';
  return false;
}
const removeFiles = (files) => { const names = (files || []).map((f) => f.filename).filter(Boolean); if (names.length) Upload.deleteMany({ filename: { $in: names } }).catch(() => {}); };
// Wrap multer: field name `images`, validate content, then persist to MongoDB.
const images = (field = 'images') => (req, res, next) => upload.array(field, config.uploads.maxFiles)(req, res, async (err) => {
  if (err) {
    if (err.code === 'LIMIT_FILE_SIZE') return next(new ApiError(400, `Each image must be ${config.uploads.maxBytes / 1048576} MB or smaller.`));
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return next(new ApiError(400, `At most ${config.uploads.maxFiles} images are allowed.`));
    return next(err.status ? err : new ApiError(400, err.message));
  }
  try {
    if ((req.files || []).some((f) => !sniff(f))) return next(new ApiError(400, 'One of the files is not a valid image.'));
    for (const f of req.files || []) {
      f.filename = crypto.randomBytes(16).toString('hex') + EXT[f.mimetype];
      await Upload.create({ filename: f.filename, mimetype: f.mimetype, size: f.size, data: f.buffer });
    }
    next();
  } catch (e) { removeFiles(req.files); next(e); }
});
const meta = (f) => ({ filename: f.filename, originalName: path.basename(f.originalname).slice(0, 120), mimetype: f.mimetype, size: f.size });
module.exports = { images, removeFiles, meta };
