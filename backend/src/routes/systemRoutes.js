const express = require('express');
const { ensureSeedEmails } = require('../services/emailRepository');
const { hasGoogleConfig } = require('../services/gmailService');
const { getDatabaseStatus } = require('../config/db');

const router = express.Router();

router.get('/health', async (req, res, next) => {
  try {
    await ensureSeedEmails();

    res.json({
      status: 'ok',
      service: 'email-classifier-backend',
      googleOAuthConfigured: hasGoogleConfig(),
      database: getDatabaseStatus(),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
