const express = require('express');
const { authenticate, authorizeRoles } = require('../middlewares/authMiddleware');
const { uploadCertificate } = require('../middlewares/uploadMiddleware');
const {
  getPublicTutors,
  getPublicTutorById,
  getMyTutorProfile,
  updateMyTutorProfile,
  resubmitVerification,
  getMyDocuments,
  uploadMyDocument,
  deleteMyDocument
} = require('../controllers/tutorController');

const router = express.Router();

router.get('/', getPublicTutors);

router.get('/me', authenticate, authorizeRoles('tutor'), getMyTutorProfile);
router.put('/me', authenticate, authorizeRoles('tutor'), updateMyTutorProfile);
router.post('/me/resubmit', authenticate, authorizeRoles('tutor'), resubmitVerification);
router.get('/me/documents', authenticate, authorizeRoles('tutor'), getMyDocuments);
router.post(
  '/me/documents',
  authenticate,
  authorizeRoles('tutor'),
  uploadCertificate.single('sertifikat'),
  uploadMyDocument
);
router.delete('/me/documents/:idDocument', authenticate, authorizeRoles('tutor'), deleteMyDocument);

router.get('/:id', getPublicTutorById);

module.exports = router;