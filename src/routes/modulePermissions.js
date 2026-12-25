const express = require('express');
const router = express.Router();
const modulePermissionController = require('../controllers/modulePermissionController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');

router.use(authenticateToken);

router.get('/', hasPermission('users.read'), modulePermissionController.getModulePermissions);
router.get('/user/:userId', hasPermission('users.read'), modulePermissionController.getUserModulePermissions);
router.put('/user/:userId', hasPermission('users.update'), modulePermissionController.setModulePermission);
router.delete('/user/:userId/branch/:branchId', hasPermission('users.update'), modulePermissionController.deleteModulePermission);
router.get('/matrix', hasPermission('users.read'), modulePermissionController.getAllModulePermissionsMatrix);

module.exports = router;
