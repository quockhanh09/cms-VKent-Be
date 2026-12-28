const express = require('express');
const router = express.Router();
const financeController = require('../controllers/financeController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');

router.use(authenticateToken);
router.get('/', hasPermission('users.read'), financeController.listFinance);
router.post('/', hasPermission('users.create'), financeController.createFinance);

module.exports = router;
