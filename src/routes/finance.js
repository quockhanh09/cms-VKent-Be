const express = require('express');
const router = express.Router();
const financeController = require('../controllers/financeController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');

router.use(authenticateToken);

// Dự toán
router.get('/budgets', hasPermission('budget.read'), financeController.listBudgets);
router.get('/budgets/:id', hasPermission('budget.read'), financeController.getBudget);
router.post('/budgets', hasPermission('budget.create'), financeController.createBudget);
router.put('/budgets/:id', hasPermission('budget.update'), financeController.updateBudget);
router.put('/budgets/:id/approve', hasPermission('budget.approve'), financeController.approveBudget);
router.delete('/budgets/:id', hasPermission('budget.delete'), financeController.deleteBudget);
router.get('/budgets/export', hasPermission('budget.export'), financeController.exportBudgets);

// Thu - chi
router.get('/transactions', hasPermission('transaction.read'), financeController.listTransactions);
router.post('/transactions', hasPermission('transaction.create'), financeController.createTransaction);
router.put('/transactions/:id', hasPermission('transaction.update'), financeController.updateTransaction);
router.delete('/transactions/:id', hasPermission('transaction.delete'), financeController.deleteTransaction);

// Số dư đầu kỳ - cuối kỳ
router.get('/opening-balances', hasPermission('balance.read'), financeController.listOpeningBalances);
router.put('/opening-balances', hasPermission('balance.set'), financeController.setOpeningBalance);
router.put('/periods/:id/close', hasPermission('period.close'), financeController.closePeriod);

// Danh mục
router.get('/categories', hasPermission('category.read'), financeController.listCategories);
router.post('/categories', hasPermission('category.create'), financeController.createCategory);
router.put('/categories/:id', hasPermission('category.update'), financeController.updateCategory);
router.delete('/categories/:id', hasPermission('category.delete'), financeController.deleteCategory);

// Nhật ký sửa đổi tài chính
router.get('/audit', hasPermission('finance.audit.read'), financeController.listAudit);

module.exports = router;
