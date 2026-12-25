const express = require('express');
const router = express.Router();
const roleController = require('../controllers/roleController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');

router.use(authenticateToken);

router.get('/', hasPermission('roles.read'), roleController.listRoles);
router.get('/:id', hasPermission('roles.read'), roleController.getRole);
router.post('/', hasPermission('roles.create'), roleController.createRole);
router.put('/:id', hasPermission('roles.update'), roleController.updateRole);
router.delete('/:id', hasPermission('roles.delete'), roleController.deleteRole);
router.put('/:id/permissions', hasPermission('permissions.assign'), roleController.assignPermissions);

module.exports = router;
