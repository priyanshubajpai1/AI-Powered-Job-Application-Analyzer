const express = require('express');
const { fetchRecentEmails, hasGoogleConfig } = require('../services/gmailService');
const { answerEmailQueryWithContext, cosineSimilarity, embedText, getRelevantEmails } = require('../services/ollamaService');
const { countByCategory, ensureSeedEmails, listEmails, searchEmailsByText, upsertEmails } = require('../services/emailRepository');
const { ollama } = require('../config/env');
const Email = require('../models/Email');
const mongoose = require('mongoose');

const router = express.Router();

router.get('/emails', async (req, res, next) => {
  try {
    await ensureSeedEmails();
    const emails = await listEmails(req.query);

    res.json({
      emails,
      total: emails.length
    });
  } catch (error) {
    next(error);
  }
});

router.get('/emails/raw', async (req, res, next) => {
  try {
    await ensureSeedEmails();
    const emails = await listEmails();

    res.json({ emails });
  } catch (error) {
    next(error);
  }
});

router.get('/categories', async (req, res, next) => {
  try {
    await ensureSeedEmails();
    res.json(await countByCategory());
  } catch (error) {
    next(error);
  }
});

router.post('/emails/sync', async (req, res, next) => {
  try {
    if (!hasGoogleConfig()) {
      return res.status(503).json({
        error: 'Google OAuth is not configured'
      });
    }

    const maxResults = Number(req.body?.maxResults || 25);
    const gmailEmails = await fetchRecentEmails({ maxResults });
    const result = await upsertEmails(gmailEmails);

    res.json({
      synced: gmailEmails.length,
      ...result
    });
  } catch (error) {
    if (String(error.message || '').includes('No Google OAuth tokens are stored yet')) {
      return res.status(503).json({
        error: 'Google OAuth is configured but no authorized Gmail session has been completed yet. Open the Google consent URL first.'
      });
    }

    next(error);
  }
});

router.post('/query', async (req, res, next) => {
  try {
    await ensureSeedEmails();
    const query = req.body?.query || '';
    const mode = req.body?.mode || 'all';
    const emailId = req.body?.emailId || '';

    if (mode === 'single' && emailId) {
      let email = null;

      if (mongoose.Types.ObjectId.isValid(emailId)) {
        email = await Email.findById(emailId).lean();
      }

      if (!email) {
        email = await Email.findOne({ gmailMessageId: emailId }).lean();
      }

      if (!email) {
        return res.json({ answer: 'Not found in emails', matches: [] });
      }

      const result = await answerEmailQueryWithContext(query, [email], ollama);
      return res.json(result);
    }

    const allEmails = await listEmails({ includeOther: true });
    const keywordEmails = await searchEmailsByText(query, { includeOther: true, limit: 12 });

    let semanticEmails = [];

    try {
      const queryEmbedding = await embedText(ollama, query);
      if (queryEmbedding.length > 0) {
        semanticEmails = allEmails
          .filter((email) => Array.isArray(email.embedding) && email.embedding.length > 0)
          .map((email) => ({
            email,
            score: cosineSimilarity(queryEmbedding, email.embedding)
          }))
          .sort((left, right) => right.score - left.score)
          .slice(0, 6)
          .map((item) => item.email);
      }
    } catch (error) {
      semanticEmails = [];
    }

    const merged = new Map();

    for (const email of keywordEmails) {
      const key = email._id ? String(email._id) : email.gmailMessageId;
      merged.set(key, { email, score: 0.2 });
    }

    for (const email of semanticEmails) {
      const key = email._id ? String(email._id) : email.gmailMessageId;
      const existing = merged.get(key);
      const score = existing ? Math.max(existing.score, 0.6) : 0.6;
      merged.set(key, { email, score });
    }

    // Always run pattern matching (not just as fallback) so sender-hint queries like
    // "from Yash Choudhary" reliably surface the correct emails even when keyword/
    // semantic search returns unrelated results.
    const patternEmails = getRelevantEmails(query, allEmails);
    for (const email of patternEmails) {
      const key = email._id ? String(email._id) : email.gmailMessageId;
      const existing = merged.get(key);
      if (!existing || existing.score < 0.4) {
        merged.set(key, { email, score: 0.4 });
      }
    }

    // Boost emails from a sender explicitly named in the query ("from X") so they
    // always rank above unrelated keyword/semantic matches.
    const fromMatch = String(query).toLowerCase().match(/\bfrom\s+([a-z\s]+?)(?:[?!.,]|$)/);
    const senderHint = fromMatch ? fromMatch[1].trim() : '';
    if (senderHint) {
      const senderTokens = senderHint.split(/\s+/).filter((t) => t.length > 2);
      for (const [key, entry] of merged.entries()) {
        const senderLower = String(entry.email.sender || '').toLowerCase();
        if (senderTokens.some((token) => senderLower.includes(token))) {
          merged.set(key, { ...entry, score: Math.max(entry.score, 0.9) });
        }
      }
    }

    let topEmails = Array.from(merged.values())
      .sort((left, right) => right.score - left.score)
      .slice(0, 5)
      .map((item) => item.email);

    if (topEmails.length === 0) {
      topEmails = getRelevantEmails(query, allEmails).slice(0, 5);
    }

    const result = await answerEmailQueryWithContext(query, topEmails, ollama);

    res.json(result);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
