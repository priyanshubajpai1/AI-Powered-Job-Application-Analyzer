const express = require('express');
const { frontendUrl } = require('../config/env');
const {
  exchangeCodeForTokens,
  getAuthUrl,
  getGoogleOAuthStatus,
  hasGoogleConfig
} = require('../services/gmailService');

const router = express.Router();

router.get('/google/status', async (req, res, next) => {
  try {
    const status = await getGoogleOAuthStatus();
    res.json(status);
  } catch (error) {
    next(error);
  }
});

router.get('/google/url', (req, res) => {
  if (!hasGoogleConfig()) {
    return res.status(503).json({
      error: 'Google OAuth is not configured'
    });
  }

  res.json({ url: getAuthUrl() });
});

router.get('/google/callback', async (req, res, next) => {
  try {
    const { code } = req.query;

    if (!code) {
      if (frontendUrl) {
        return res.redirect(`${frontendUrl}?oauth=error&message=${encodeURIComponent('Missing authorization code')}`);
      }

      return res.status(400).json({ error: 'Missing authorization code' });
    }

    const result = await exchangeCodeForTokens(code);

    if (frontendUrl) {
      return res.redirect(
        `${frontendUrl}?oauth=success&message=${encodeURIComponent('Google OAuth tokens stored successfully.')}&email=${encodeURIComponent(result.emailAddress || '')}`
      );
    }

    res.json({
      message: 'Google OAuth tokens stored successfully.',
      ...result
    });
  } catch (error) {
    if (frontendUrl) {
      return res.redirect(`${frontendUrl}?oauth=error&message=${encodeURIComponent(error.message)}`);
    }

    next(error);
  }
});

module.exports = router;
