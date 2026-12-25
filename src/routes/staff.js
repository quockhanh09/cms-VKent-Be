const express = require('express');
const router = express.Router();
const staffController = require('../controllers/staffController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');

router.use(authenticateToken);

router.get('/', hasPermission('users.read'), staffController.listStaff);
router.get('/:id', hasPermission('users.read'), staffController.getStaff);
router.post('/', hasPermission('users.create'), staffController.createStaff);
router.put('/:id', hasPermission('users.update'), staffController.updateStaff);
router.delete('/:id', hasPermission('users.delete'), staffController.deleteStaff);
router.put('/:id/link-user', hasPermission('users.update'), staffController.linkUser);

module.exports = router;
