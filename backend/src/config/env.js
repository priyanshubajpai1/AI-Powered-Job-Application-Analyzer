const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function getEnv(name, fallback = '') {
  const value = process.env[name];
  return value === undefined || value === null || value === '' ? fallback : value;
}

function parseGoogleRefreshToken(rawValue) {
  const value = getEnv('GOOGLE_REFRESH_TOKEN', rawValue);

  if (!value) {
    return null;
  }

  try {
    const parsed = JSON.parse(value);

    if (parsed && typeof parsed === 'object') {
      return {
        accessToken: parsed.access_token || '',
        refreshToken: parsed.refresh_token || '',
        scope: parsed.scope || '',
        tokenType: parsed.token_type || '',
        refreshTokenExpiresIn: parsed.refresh_token_expires_in || null,
        expiryDate: parsed.expiry_date || null
      };
    }
  } catch (error) {
    // Not JSON, treat as a raw refresh token.
  }

  return {
    accessToken: '',
    refreshToken: value,
    scope: '',
    tokenType: '',
    refreshTokenExpiresIn: null,
    expiryDate: null
  };
}

module.exports = {
  appName: 'email-classifier-backend',
  env: getEnv('NODE_ENV', 'development'),
  port: Number(getEnv('PORT', 3000)),
  mongoUri: getEnv('MONGODB_URI', 'mongodb://127.0.0.1:27017/email_classifier'),
  frontendUrl: getEnv('FRONTEND_URL', 'http://localhost:5173'),
  google: {
    clientId: getEnv('GOOGLE_CLIENT_ID'),
    clientSecret: getEnv('GOOGLE_CLIENT_SECRET'),
    redirectUri: getEnv('GOOGLE_REDIRECT_URI', 'http://localhost:3000/api/auth/google/callback'),
    token: parseGoogleRefreshToken(getEnv('GOOGLE_REFRESH_TOKEN'))
  },
  ollama: {
    url: getEnv('OLLAMA_URL', 'http://localhost:11434'),
    model: getEnv('OLLAMA_MODEL', 'llama3.2:3b'),
    embedModel: getEnv('OLLAMA_EMBED_MODEL', 'nomic-embed-text'),
    timeoutMs: Number(getEnv('OLLAMA_TIMEOUT', 120000)),
    temperature: Number(getEnv('OLLAMA_TEMPERATURE', 0.1))
  }
};
