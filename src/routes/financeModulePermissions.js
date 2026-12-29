const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');
const ctrl = require('../controllers/financeModulePermissionController');

router.use(authenticateToken);

router.get('/user/:userId', hasPermission('users.read'), ctrl.getUserModulePermissions);
router.put('/user/:userId', hasPermission('users.update'), ctrl.setUserModulePermission);
router.get('/matrix', hasPermission('users.read'), ctrl.getUserModuleMatrix);

module.exports = router;
