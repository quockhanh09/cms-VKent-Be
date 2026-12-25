const express = require('express');
const router = express.Router();
const notificationController = require('../controllers/notificationController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');

router.use(authenticateToken);

router.get('/', hasPermission('notifications.read'), notificationController.listNotifications);
router.get('/:id', hasPermission('notifications.read'), notificationController.getNotification);
router.post('/', hasPermission('notifications.create'), notificationController.createNotification);
router.put('/:id/read', notificationController.markAsRead);
router.put('/read-all', notificationController.markAllAsRead);
router.delete('/:id', hasPermission('notifications.create'), notificationController.deleteNotification);

module.exports = router;
