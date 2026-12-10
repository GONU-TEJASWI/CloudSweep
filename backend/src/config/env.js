const dotenv = require('dotenv');

// Load environment variables from .env at runtime.
// Credentials inside .env are never inspected, printed, or modified here.
dotenv.config();

module.exports = {
  port: process.env.PORT || 5000,
  mongoUri: process.env.MONGODB_URI,
};
