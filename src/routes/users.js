const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission, protectImmutableRoles } = require('../middleware/rbac');

router.use(authenticateToken);

router.get('/', hasPermission('users.read'), userController.listUsers);
router.get('/:id', hasPermission('users.read'), protectImmutableRoles(), userController.getUser);
router.post('/', hasPermission('users.create'), userController.createUser);
router.post('/bulk', hasPermission('users.create'), userController.bulkCreateUsers);
router.put('/:id', hasPermission('users.update'), protectImmutableRoles(), userController.updateUser);
router.delete('/:id', hasPermission('users.delete'), protectImmutableRoles(), userController.deleteUser);
router.put('/:id/lock', hasPermission('users.lock'), protectImmutableRoles(), userController.lockUser);
router.put('/:id/unlock', hasPermission('users.lock'), protectImmutableRoles(), userController.unlockUser);
router.put('/:id/suspend', hasPermission('users.suspend'), protectImmutableRoles(), userController.suspendUser);
router.put('/:id/reactivate', hasPermission('users.suspend'), protectImmutableRoles(), userController.reactivateUser);

module.exports = router;
