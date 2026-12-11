const express = require('express');
const router = express.Router();
const resourceController = require('../controllers/resourceController');
const validateResource = require('../middleware/validateResource');
const productionDeleteConfirmation = require('../middleware/productionDeleteConfirmation');

// All routes are prefixed with /api
router.get('/resources', validateResource.validateQuery, resourceController.list);
router.get('/resources/:id', resourceController.show);
router.post('/resources', validateResource.validateCreate, resourceController.create);
router.put('/resources/:id', validateResource.validateUpdate, resourceController.update);
router.delete('/resources/:id', productionDeleteConfirmation, resourceController.remove);

router.get('/expired-resources', resourceController.expired);
router.get('/costs/grouped-by-owner', validateResource.validateQuery, resourceController.groupedCosts);
router.get('/costs/recommendations', resourceController.recommendations);

module.exports = router;