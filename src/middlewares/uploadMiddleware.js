const fs = require('fs');
const path = require('path');
const multer = require('multer');

const uploadRoot = path.join(__dirname, '..', '..', 'uploads');
const MB = 1024 * 1024;

function createUploader({ subfolder, maxSizeMb, allowedMimeTypes, allowedExtensions, invalidMessage }) {
  const targetDir = path.join(uploadRoot, subfolder);
  fs.mkdirSync(targetDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, targetDir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const uniqueName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
      cb(null, uniqueName);
    }
  });

  const fileFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const isMimeValid = allowedMimeTypes.includes(file.mimetype);
    const isExtValid = allowedExtensions.includes(ext);

    if (isMimeValid && isExtValid) {
      return cb(null, true);
    }

    const error = new Error(invalidMessage);
    error.statusCode = 400;
    return cb(error, false);
  };

  return multer({
    storage,
    fileFilter,
    limits: { fileSize: maxSizeMb * MB }
  });
}

const uploadProfilePhoto = createUploader({
  subfolder: 'profiles',
  maxSizeMb: 2,
  allowedMimeTypes: ['image/jpeg', 'image/png'],
  allowedExtensions: ['.jpg', '.jpeg', '.png'],
  invalidMessage: 'Foto profil harus berformat JPG atau PNG maksimal 2 MB'
});

const uploadPaymentProof = createUploader({
  subfolder: 'payments',
  maxSizeMb: 2,
  allowedMimeTypes: ['image/jpeg', 'image/png'],
  allowedExtensions: ['.jpg', '.jpeg', '.png'],
  invalidMessage: 'Bukti pembayaran harus berformat JPG atau PNG maksimal 2 MB'
});

const uploadCertificate = createUploader({
  subfolder: 'certificates',
  maxSizeMb: 5,
  allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
  allowedExtensions: ['.pdf', '.jpg', '.jpeg', '.png'],
  invalidMessage: 'Sertifikat harus berformat PDF, JPG, atau PNG maksimal 5 MB'
});

function toPublicPath(subfolder, filename) {
  return `/uploads/${subfolder}/${filename}`;
}

function removeFileSafe(storedPath) {
  if (!storedPath || typeof storedPath !== 'string') {
    return;
  }

  const normalized = storedPath.replace(/\\/g, '/').replace(/^\/?uploads\//, '');
  const fullPath = path.resolve(uploadRoot, normalized);
  const resolvedRoot = path.resolve(uploadRoot) + path.sep;

  if (fullPath.startsWith(resolvedRoot) && fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
}

module.exports = {
  uploadRoot,
  uploadProfilePhoto,
  uploadPaymentProof,
  uploadCertificate,
  toPublicPath,
  removeFileSafe
};