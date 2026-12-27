const express = require('express');
const { authenticate, authorizeRoles } = require('../middlewares/authMiddleware');
const { uploadPaymentProof } = require('../middlewares/uploadMiddleware');
const {
  submitPayment,
  getPayments,
  getPaymentById,
  getPaymentByBookingId,
  confirmPayment,
  rejectPayment
} = require('../controllers/paymentController');

const router = express.Router();

router.use(authenticate);

router.post(
  '/',
  authorizeRoles('murid'),
  uploadPaymentProof.single('bukti_gambar'),
  submitPayment
);
router.get('/', authorizeRoles('murid', 'tutor', 'admin'), getPayments);
router.get('/booking/:idBooking', authorizeRoles('murid', 'tutor', 'admin'), getPaymentByBookingId);
router.get('/:id', authorizeRoles('murid', 'tutor', 'admin'), getPaymentById);

router.patch('/:id/confirm', authorizeRoles('tutor', 'admin'), confirmPayment);
router.patch('/:id/reject', authorizeRoles('tutor', 'admin'), rejectPayment);

module.exports = router;