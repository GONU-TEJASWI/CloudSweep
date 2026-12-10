const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const Resource = require('./src/models/Resource');
const resourceRoutes = require('./src/routes/resourceRoutes');
const { port, mongoUri } = require('./src/config/env');

const app = express();
const startServer = async () => {
  try {
    if (!mongoUri) {
      console.error('MONGODB_URI is not set');
      process.exit(1);
    }

    // Connect to MongoDB Atlas using the existing MONGODB_URI
    await mongoose.connect(mongoUri);
    console.log('MongoDB connected');

    // Create the resources collection if it doesn't exist
    await Resource.init(); // ensures model is registered; collection created lazily by Mongoose

    app.use(cors());
    app.use(express.json());

    // API routes, all under /api
    app.use('/api', resourceRoutes);

    app.get('/api/health', (req, res) => {
      res.json({ status: 'ok', timestamp: new Date().toISOString() });
    });

    app.listen(port, () => {
      console.log(`Server running on port ${port}`);
    });
  } catch (err) {
    console.error('Server failed to start:', err.message);
    process.exit(1);
  }
};

startServer();

module.exports = app;
