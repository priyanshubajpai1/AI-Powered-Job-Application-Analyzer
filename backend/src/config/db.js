const mongoose = require('mongoose');
const { mongoUri } = require('./env');

let connectionPromise = null;
let reconnectInterval = null;
let lastConnectionError = '';

function getReadyStateName(readyState) {
  switch (readyState) {
    case 0:
      return 'disconnected';
    case 1:
      return 'connected';
    case 2:
      return 'connecting';
    case 3:
      return 'disconnecting';
    default:
      return 'unknown';
  }
}

async function connectDatabase() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (!connectionPromise) {
    connectionPromise = mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 5000
    });
  }

  try {
    await connectionPromise;
    lastConnectionError = '';
  } catch (error) {
    lastConnectionError = error.message;
    connectionPromise = null;
    throw error;
  }

  return mongoose.connection;
}

function startDatabaseReconnect(intervalMs = 15000) {
  if (reconnectInterval) {
    return;
  }

  reconnectInterval = setInterval(async () => {
    if (mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2) {
      return;
    }

    try {
      await connectDatabase();
      console.log('MongoDB reconnected');
    } catch (error) {
      // Keep retry loop running; detailed message is available in status.
    }
  }, intervalMs);
}

function stopDatabaseReconnect() {
  if (!reconnectInterval) {
    return;
  }

  clearInterval(reconnectInterval);
  reconnectInterval = null;
}

function getDatabaseStatus() {
  return {
    connected: mongoose.connection.readyState === 1,
    state: getReadyStateName(mongoose.connection.readyState),
    lastError: lastConnectionError || null
  };
}

module.exports = {
  connectDatabase,
  getDatabaseStatus,
  startDatabaseReconnect,
  stopDatabaseReconnect
};
