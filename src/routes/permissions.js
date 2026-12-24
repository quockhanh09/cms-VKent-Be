const express = require('express');
const router = express.Router();
const permissionController = require('../controllers/permissionController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');

router.use(authenticateToken);

router.get('/', hasPermission('permissions.read'), permissionController.listPermissions);
router.get('/resources', hasPermission('permissions.read'), permissionController.listPermissionResources);

module.exports = router;
