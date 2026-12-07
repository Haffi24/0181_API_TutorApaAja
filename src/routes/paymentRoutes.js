const express = require('express');
const { authenticate, authorizeRoles } = require('../middlewares/authMiddleware');
const { uploadPaymentProof } = require('../middlewares/uploadMiddleware');
const {
  submitPayment,
  getPayments,
  getPaymentById,
  getPaymentByBookingId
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

module.exports = router;