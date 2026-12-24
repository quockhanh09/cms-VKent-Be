const express = require('express');
const router = express.Router();
const documentController = require('../controllers/documentController');
const { authenticateToken } = require('../middleware/auth');
const { hasPermission } = require('../middleware/rbac');

router.use(authenticateToken);

router.get('/', hasPermission('documents.read'), documentController.listDocuments);
router.get('/categories', hasPermission('documents.read'), documentController.getDocumentCategories);
router.get('/:id', hasPermission('documents.read'), documentController.getDocument);
router.post('/', hasPermission('documents.create'), documentController.upload.single('file'), documentController.uploadDocument);
router.get('/:id/download', hasPermission('documents.read'), documentController.downloadDocument);
router.delete('/:id', hasPermission('documents.delete'), documentController.deleteDocument);

module.exports = router;
