const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const config = require('../config');
const hrController = require('../controllers/hrController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');

const uploadDir = config.UPLOAD_DIR;
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${unique}${path.extname(file.originalname)}`);
  },
});
const upload = multer({ storage, limits: { fileSize: config.MAX_FILE_SIZE } });

router.use(authenticateToken);

router.get('/report', hasPermission('users.read'), hrController.getStaffReport);
router.get('/export', hasPermission('users.read'), hrController.exportStaff);
router.get('/:id', hasPermission('users.read'), hrController.getStaffDetail);
router.put('/:id', hasPermission('users.update'), hrController.updateStaffDetails);
router.post('/positions', hasPermission('users.create'), hrController.createJobPosition);
router.delete('/positions/:id', hasPermission('users.delete'), hrController.deleteJobPosition);
router.post('/contracts', hasPermission('users.create'), hrController.createContract);
router.post('/attendance', hasPermission('users.create'), hrController.createAttendance);
router.post('/leave', hasPermission('users.create'), hrController.createLeaveRequest);
router.post('/assets', hasPermission('users.create'), hrController.createAsset);
router.post('/documents', hasPermission('users.create'), upload.single('file'), hrController.uploadStaffDocument);

module.exports = router;
