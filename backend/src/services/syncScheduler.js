const { fetchRecentEmails, hasGoogleConfig } = require('./gmailService');
const { upsertEmails } = require('./emailRepository');

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

let syncTimer = null;
let isSyncing = false;

async function runSync() {
  if (isSyncing) {
    return;
  }

  if (!hasGoogleConfig()) {
    return;
  }

  isSyncing = true;

  try {
    const emails = await fetchRecentEmails({ maxResults: 25 });
    const result = await upsertEmails(emails);
    const newCount = result.inserted || 0;

    if (newCount > 0) {
      console.log(`[auto-sync] ${newCount} new email(s) saved (${result.matched || 0} already existed)`);
    }
  } catch (error) {
    // "No OAuth tokens" just means Gmail isn't connected yet — not an error worth logging loudly.
    if (!String(error.message).includes('No Google OAuth tokens')) {
      console.warn(`[auto-sync] Sync failed: ${error.message}`);
    }
  } finally {
    isSyncing = false;
  }
}

function startAutoSync(intervalMs = DEFAULT_INTERVAL_MS) {
  if (syncTimer) {
    return;
  }

  // Attempt an initial sync shortly after startup so the inbox is fresh immediately.
  setTimeout(runSync, 10_000);

  syncTimer = setInterval(runSync, intervalMs);
  console.log(`[auto-sync] Scheduled every ${intervalMs / 1000}s`);
}

function stopAutoSync() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
}

module.exports = { startAutoSync, stopAutoSync };
