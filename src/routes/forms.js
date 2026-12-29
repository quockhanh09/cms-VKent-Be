const express = require('express');
const router = express.Router();
const formsController = require('../controllers/formsController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');

router.use(authenticateToken);

router.get('/', hasPermission('forms.read'), formsController.listForms);
router.get('/groups', hasPermission('forms.read'), formsController.getFormGroups);
router.get('/:id', hasPermission('forms.read'), formsController.getForm);
router.post('/', hasPermission('forms.create'), formsController.upload.single('file'), formsController.uploadForm);
router.put('/:id', hasPermission('forms.update'), formsController.updateForm);
router.delete('/:id', hasPermission('forms.delete'), formsController.deleteForm);

module.exports = router;
