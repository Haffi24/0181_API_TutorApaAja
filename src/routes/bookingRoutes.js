const express = require('express');
const { authenticate, authorizeRoles } = require('../middlewares/authMiddleware');
const {
  createBooking,
  getBookings,
  getBookingById,
  confirmBooking,
  rejectBooking,
  cancelBooking,
  completeBooking
} = require('../controllers/bookingController');

const router = express.Router();

router.use(authenticate);

router.post('/', authorizeRoles('murid'), createBooking);
router.get('/', authorizeRoles('murid', 'tutor', 'admin'), getBookings);
router.get('/:id', authorizeRoles('murid', 'tutor', 'admin'), getBookingById);

router.patch('/:id/confirm', authorizeRoles('tutor'), confirmBooking);
router.patch('/:id/reject', authorizeRoles('tutor'), rejectBooking);
router.patch('/:id/cancel', authorizeRoles('murid'), cancelBooking);
router.patch('/:id/complete', authorizeRoles('tutor'), completeBooking);

module.exports = router;