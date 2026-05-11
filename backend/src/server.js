const app = require('./app');
const { appName, env, google, port } = require('./config/env');
const { connectDatabase, startDatabaseReconnect } = require('./config/db');
const { startAutoSync } = require('./services/syncScheduler');

function syncGoogleRedirectUri(runtimePort) {
  if (!google || !google.redirectUri) {
    return;
  }

  try {
    const redirectUrl = new URL(google.redirectUri);
    const isLocalHost = redirectUrl.hostname === 'localhost' || redirectUrl.hostname === '127.0.0.1';

    if (!isLocalHost || runtimePort === port) {
      return;
    }

    redirectUrl.port = String(runtimePort);
    google.redirectUri = redirectUrl.toString();
    console.warn(`Updated Google OAuth redirect URI for runtime port: ${google.redirectUri}`);
  } catch (error) {
    console.warn(`Could not update Google OAuth redirect URI: ${error.message}`);
  }
}

function listenWithFallback(preferredPort, maxAttempts = 10) {
  let attempts = 0;

  function attempt(listenPort) {
    const server = app.listen(listenPort, () => {
      syncGoogleRedirectUri(listenPort);
      console.log(`${appName} running on http://localhost:${listenPort} (${env})`);
    });

    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE' && env !== 'production' && attempts < maxAttempts) {
        attempts += 1;
        const nextPort = listenPort + 1;
        console.warn(`Port ${listenPort} is in use. Retrying on ${nextPort}...`);
        attempt(nextPort);
        return;
      }

      console.error(error);
      process.exit(1);
    });
  }

  attempt(preferredPort);
}

async function start() {
  try {
    try {
      await connectDatabase();
      console.log('MongoDB connected');
    } catch (databaseError) {
      console.warn(`MongoDB connection skipped: ${databaseError.message}`);
      startDatabaseReconnect();
    }

    listenWithFallback(port);
    startAutoSync();
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}

start();
