const express = require('express');
const router = express.Router();
const budgetController = require('../controllers/budgetController');
const validateBudget = require('../middleware/validateBudget');

// All routes are prefixed with /api (mounted in index.js).
router.get('/budget', budgetController.getBudget);
router.put('/budget', validateBudget, budgetController.updateBudget);

module.exports = router;
