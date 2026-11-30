const express = require('express');
const { authenticate } = require('../middlewares/authMiddleware');
const { uploadProfilePhoto } = require('../middlewares/uploadMiddleware');
const { getMyProfile, updateMyProfile } = require('../controllers/userController');

const router = express.Router();

router.use(authenticate);
router.get('/me', getMyProfile);
router.put('/me', uploadProfilePhoto.single('foto_profil'), updateMyProfile);

module.exports = router;