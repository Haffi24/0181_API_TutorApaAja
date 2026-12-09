const express = require('express');
const { authenticate, authorizeRoles } = require('../middlewares/authMiddleware');
const {
  createReview,
  getReviewsByTutor,
  getMyReviews,
  getReviewByBookingId
} = require('../controllers/reviewController');

const router = express.Router();

router.get('/tutor/:idTutor', getReviewsByTutor);

router.use(authenticate);

router.post('/', authorizeRoles('murid'), createReview);
router.get('/me', authorizeRoles('murid', 'tutor'), getMyReviews);
router.get('/booking/:idBooking', authorizeRoles('murid', 'tutor', 'admin'), getReviewByBookingId);

module.exports = router;