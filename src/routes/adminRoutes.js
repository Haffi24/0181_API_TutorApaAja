const express = require('express');
const { authenticate, authorizeRoles } = require('../middlewares/authMiddleware');
const {
  getAdminDashboard,
  getAdminTutors,
  getAdminTutorById,
  approveTutor,
  rejectTutor,
  getAdminUsers,
  getAdminUserById,
  updateAdminUserStatus
} = require('../controllers/adminController');

const router = express.Router();

router.use(authenticate, authorizeRoles('admin'));

router.get('/dashboard', getAdminDashboard);

router.get('/tutors', getAdminTutors);
router.get('/tutors/:id', getAdminTutorById);
router.patch('/tutors/:id/approve', approveTutor);
router.patch('/tutors/:id/reject', rejectTutor);

router.get('/users', getAdminUsers);
router.get('/users/:id', getAdminUserById);
router.patch('/users/:id/status', updateAdminUserStatus);

module.exports = router;