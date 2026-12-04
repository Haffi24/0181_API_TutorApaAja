const express = require('express');
const { authenticate, authorizeRoles } = require('../middlewares/authMiddleware');
const {
  getPublicTutorSchedules,
  getMySchedules,
  createSchedule,
  updateSchedule,
  deleteSchedule
} = require('../controllers/scheduleController');

const router = express.Router();

router.get('/tutor/:idTutor', getPublicTutorSchedules);

router.get('/me', authenticate, authorizeRoles('tutor'), getMySchedules);
router.post('/', authenticate, authorizeRoles('tutor'), createSchedule);
router.put('/:id', authenticate, authorizeRoles('tutor'), updateSchedule);
router.delete('/:id', authenticate, authorizeRoles('tutor'), deleteSchedule);

module.exports = router;