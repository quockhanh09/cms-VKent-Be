const express = require('express');
const router = express.Router();
const auditController = require('../controllers/auditController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');

router.use(authenticateToken);
router.get('/', hasPermission('audit.read'), auditController.listAuditLogs);

module.exports = router;
