const express = require('express');
const router = express.Router();
const branchController = require('../controllers/branchController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');

router.use(authenticateToken);

router.get('/', hasPermission('branches.read'), branchController.listBranches);
router.get('/:id', hasPermission('branches.read'), branchController.getBranch);
router.post('/', hasPermission('branches.create'), branchController.createBranch);
router.put('/:id', hasPermission('branches.update'), branchController.updateBranch);
router.delete('/:id', hasPermission('branches.delete'), branchController.deleteBranch);
router.post('/switch', branchController.switchBranch);

module.exports = router;
