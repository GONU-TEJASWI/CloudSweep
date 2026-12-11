const express = require('express');
const router = express.Router();
const activityController = require('../controllers/activityController');
const validateActivityQuery = require('../middleware/validateActivityQuery');

// All routes are prefixed with /api (mounted in index.js).
router.get('/activities', validateActivityQuery, activityController.list);

module.exports = router;
