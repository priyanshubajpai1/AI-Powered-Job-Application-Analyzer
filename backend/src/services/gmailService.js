const { google } = require('googleapis');
const mongoose = require('mongoose');
const OAuthToken = require('../models/OAuthToken');
const { google: googleEnv } = require('../config/env');
const { classifyEmail } = require('./classifier');
const { ollama } = require('../config/env');
const { embedText } = require('./ollamaService');
const { readCachedTokens, writeCachedTokens } = require('./tokenCache');

function isDatabaseAvailable() {
  return mongoose.connection.readyState === 1;
}

function isConfiguredValue(value) {
  return Boolean(value) && !String(value).trim().startsWith('your_');
}

function hasGoogleConfig() {
  return isConfiguredValue(googleEnv.clientId) && isConfiguredValue(googleEnv.clientSecret) && isConfiguredValue(googleEnv.redirectUri);
}

function createOAuthClient() {
  if (!hasGoogleConfig()) {
    throw new Error('Google OAuth is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI.');
  }

  return new google.auth.OAuth2(
    googleEnv.clientId,
    googleEnv.clientSecret,
    googleEnv.redirectUri
  );
}

function getAuthUrl() {
  const client = createOAuthClient();

  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: ['https://www.googleapis.com/auth/gmail.readonly']
  });
}

function getCredentialsFromEnv() {
  const token = googleEnv.token;

  if (!token) {
    return null;
  }

  return {
    access_token: token.accessToken || undefined,
    refresh_token: token.refreshToken || undefined,
    expiry_date: token.expiryDate || undefined,
    scope: token.scope || undefined,
    token_type: token.tokenType || undefined
  };
}

function hasEnvTokenCredentials() {
  const credentials = getCredentialsFromEnv();
  return Boolean(credentials && (credentials.refresh_token || credentials.access_token));
}

async function exchangeCodeForTokens(code) {
  const client = createOAuthClient();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);

  const gmail = google.gmail({ version: 'v1', auth: client });
  const profile = await gmail.users.getProfile({ userId: 'me' });

  let stored = false;

  const normalizedTokens = {
    provider: 'google',
    accessToken: tokens.access_token || '',
    refreshToken: tokens.refresh_token || '',
    scope: tokens.scope || '',
    expiryDate: tokens.expiry_date || null,
    emailAddress: profile.data.emailAddress || ''
  };

  if (isDatabaseAvailable()) {
    try {
      await OAuthToken.findOneAndUpdate(
        { provider: 'google' },
        normalizedTokens,
        { upsert: true, new: true }
      );
      stored = true;
    } catch (error) {
      stored = false;
      await writeCachedTokens(normalizedTokens);
    }
  } else {
    stored = false;
    await writeCachedTokens(normalizedTokens);
  }

  return {
    emailAddress: profile.data.emailAddress || '',
    scopes: tokens.scope || '',
    stored
  };
}

async function getStoredGoogleAuthClient() {
  const envCredentials = getCredentialsFromEnv();

  if (envCredentials && (envCredentials.refresh_token || envCredentials.access_token)) {
    const clientFromEnv = createOAuthClient();
    clientFromEnv.setCredentials(envCredentials);
    return clientFromEnv;
  }

  const cachedTokens = await readCachedTokens();

  if (cachedTokens && (cachedTokens.refreshToken || cachedTokens.accessToken)) {
    const clientFromCache = createOAuthClient();
    clientFromCache.setCredentials({
      access_token: cachedTokens.accessToken || undefined,
      refresh_token: cachedTokens.refreshToken || undefined,
      expiry_date: cachedTokens.expiryDate || undefined,
      scope: cachedTokens.scope || undefined,
      token_type: cachedTokens.tokenType || undefined
    });

    return clientFromCache;
  }

  if (!isDatabaseAvailable()) {
    throw new Error('No Google OAuth tokens are stored yet. Complete the OAuth flow first.');
  }

  try {
    const tokenDoc = await OAuthToken.findOne({ provider: 'google' }).lean();

    if (tokenDoc && (tokenDoc.refreshToken || tokenDoc.accessToken)) {
      const clientFromDb = createOAuthClient();
      clientFromDb.setCredentials({
        access_token: tokenDoc.accessToken,
        refresh_token: tokenDoc.refreshToken,
        expiry_date: tokenDoc.expiryDate || undefined
      });

      return clientFromDb;
    }
  } catch (error) {
    // Ignore database lookup failures and fall through to the error below.
  }

  throw new Error('No Google OAuth tokens are stored yet. Complete the OAuth flow first.');
}

function decodeBody(data) {
  if (!data) {
    return '';
  }

  const normalized = String(data).replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64').toString('utf8');
}

function stripHtml(html) {
  if (!html) {
    return '';
  }

  let text = String(html)
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/p\s*>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCharCode(parseInt(code, 16)));

  text = text.replace(/&#\d+;|&#x[0-9a-fA-F]+;/g, ' ');

  return text.replace(/\s+/g, ' ').trim();
}

function collectParts(payload, parts = []) {
  if (!payload) {
    return parts;
  }

  if (payload.body && payload.body.data) {
    parts.push(payload);
  }

  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      collectParts(part, parts);
    }
  }

  return parts;
}

function extractTextFromPayload(payload) {
  const parts = collectParts(payload, []);

  const plainPart = parts.find((part) => part.mimeType === 'text/plain');
  if (plainPart) {
    return decodeBody(plainPart.body?.data);
  }

  const htmlPart = parts.find((part) => part.mimeType === 'text/html');
  if (htmlPart) {
    return stripHtml(decodeBody(htmlPart.body?.data));
  }

  if (payload?.body?.data) {
    return decodeBody(payload.body.data);
  }

  return '';
}

async function fetchRecentEmails({ maxResults = 50 } = {}) {
  const client = await getStoredGoogleAuthClient();
  const gmail = google.gmail({ version: 'v1', auth: client });

  const listResponse = await gmail.users.messages.list({
    userId: 'me',
    maxResults,
    q: 'in:inbox'
  });

  const messageIds = listResponse.data.messages || [];
  const results = [];

  for (const item of messageIds) {
    const messageResponse = await gmail.users.messages.get({
      userId: 'me',
      id: item.id,
      format: 'full'
    });

    const message = messageResponse.data;
    const headers = message.payload?.headers || [];
    const subject = headers.find((header) => header.name === 'Subject')?.value || '(No subject)';
    const from = headers.find((header) => header.name === 'From')?.value || 'unknown';
    const body = extractTextFromPayload(message.payload) || message.snippet || '';
    const combinedText = `${subject} ${body}`.trim();
    let embedding = [];

    try {
      embedding = await embedText(ollama, combinedText);
    } catch (error) {
      embedding = [];
    }

    results.push({
      gmailMessageId: message.id,
      threadId: message.threadId,
      subject,
      body,
      combinedText,
      embedding,
      sender: from,
      timestamp: new Date(Number(message.internalDate) || Date.now()),
      source: 'gmail',
      labels: message.labelIds || [],
      category: classifyEmail({ subject, body, sender: from })
    });
  }

  return results;
}

async function getGoogleOAuthStatus() {
  const configured = hasGoogleConfig();

  if (!configured) {
    return {
      configured: false,
      connected: false,
      source: 'none',
      emailAddress: ''
    };
  }

  if (hasEnvTokenCredentials()) {
    return {
      configured: true,
      connected: true,
      source: 'env',
      emailAddress: ''
    };
  }

  const cachedTokens = await readCachedTokens();

  if (cachedTokens && (cachedTokens.refreshToken || cachedTokens.accessToken)) {
    return {
      configured: true,
      connected: true,
      source: 'cache',
      emailAddress: cachedTokens.emailAddress || ''
    };
  }

  if (!isDatabaseAvailable()) {
    return {
      configured: true,
      connected: false,
      source: 'none',
      emailAddress: ''
    };
  }

  try {
    const tokenDoc = await OAuthToken.findOne({ provider: 'google' }).lean();

    if (tokenDoc && (tokenDoc.refreshToken || tokenDoc.accessToken)) {
      return {
        configured: true,
        connected: true,
        source: 'database',
        emailAddress: tokenDoc.emailAddress || ''
      };
    }
  } catch (error) {
    return {
      configured: true,
      connected: false,
      source: 'unknown',
      emailAddress: ''
    };
  }

  return {
    configured: true,
    connected: false,
    source: 'none',
    emailAddress: ''
  };
}

module.exports = {
  exchangeCodeForTokens,
  fetchRecentEmails,
  getGoogleOAuthStatus,
  getAuthUrl,
  hasGoogleConfig
};
