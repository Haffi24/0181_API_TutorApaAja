const express = require('express');
const { authenticate, authorizeRoles } = require('../middlewares/authMiddleware');
const {
  createBooking,
  getBookings,
  getBookingById
} = require('../controllers/bookingController');

const router = express.Router();

router.use(authenticate);

router.post('/', authorizeRoles('murid'), createBooking);
router.get('/', authorizeRoles('murid', 'tutor', 'admin'), getBookings);
router.get('/:id', authorizeRoles('murid', 'tutor', 'admin'), getBookingById);

module.exports = router;