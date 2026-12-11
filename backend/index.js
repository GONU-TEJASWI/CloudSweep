const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const Resource = require('./src/models/Resource');
const Budget = require('./src/models/Budget');
const Activity = require('./src/models/Activity');
const resourceRoutes = require('./src/routes/resourceRoutes');
const budgetRoutes = require('./src/routes/budgetRoutes');
const activityRoutes = require('./src/routes/activityRoutes');
const { port, mongoUri } = require('./src/config/env');
const { notFound, errorHandler } = require('./src/middleware/errorHandler');
const { logError } = require('./src/utils/logger');

const app = express();

// Plain query parsing only: bracket syntax (?owner[$ne]=x) can never become
// nested objects / NoSQL operators. validateQuery provides a second layer.
app.set('query parser', 'simple');

const startServer = async () => {
  try {
    if (!mongoUri) {
      console.error('MONGODB_URI is not set');
      process.exit(1);
    }

    // Fail fast instead of hanging ~10-30s when Atlas is unreachable.
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 10000,
    });
    console.log('MongoDB connected');

    mongoose.connection.on('error', (err) => logError('mongodb', err));
    mongoose.connection.on('disconnected', () => console.error('MongoDB disconnected'));
    mongoose.connection.on('reconnected', () => console.log('MongoDB reconnected'));

    // Create the resources/budgets collections if they don't exist
    await Resource.init(); // ensures model is registered; collection created lazily by Mongoose
    await Budget.init();
    await Activity.init();

    app.use(cors());
    app.use(express.json());

    // API routes, all under /api
    app.use('/api', resourceRoutes);
    app.use('/api', budgetRoutes);
    app.use('/api', activityRoutes);

    app.get('/api/health', (req, res) => {
      if (mongoose.connection.readyState !== 1) {
        return res.status(503).json({
          status: 'error',
          timestamp: new Date().toISOString(),
          database: 'disconnected',
        });
      }
      res.json({ status: 'ok', timestamp: new Date().toISOString() });
    });

    // Consistent JSON for unknown routes and unhandled errors (incl. bad JSON).
    app.use(notFound);
    app.use(errorHandler);

    app.listen(port, () => {
      console.log(`Server running on port ${port}`);
    });
  } catch (err) {
    logError('startup', err);
    process.exit(1);
  }
};

startServer();

module.exports = app;
