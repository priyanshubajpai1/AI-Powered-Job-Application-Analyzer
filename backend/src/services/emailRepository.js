const Email = require('../models/Email');
const { classifyEmail } = require('./classifier');
const { seedEmails } = require('../data/seedEmails');
const mongoose = require('mongoose');

const DISPLAY_CATEGORIES = ['job', 'rejection', 'selection', 'offer_letter'];
const ALL_CATEGORIES = [...DISPLAY_CATEGORIES, 'other'];

function isDatabaseAvailable() {
  return mongoose.connection.readyState === 1;
}

function buildFilter({ category, search, includeOther = false }) {
  const filter = {};

  if (category && category !== 'all') {
    filter.category = category;
  } else if (!includeOther) {
    filter.category = { $in: DISPLAY_CATEGORIES };
  }

  if (search && String(search).trim()) {
    const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { subject: { $regex: escaped, $options: 'i' } },
      { body: { $regex: escaped, $options: 'i' } },
      { sender: { $regex: escaped, $options: 'i' } }
    ];
  }

  return filter;
}

async function listEmails({ category, search, includeOther = false } = {}) {
  if (!isDatabaseAvailable()) {
    return seedEmails
      .map((email) => ({
        ...email,
        category: classifyEmail(email)
      }))
      .filter((email) => {
        if (!includeOther && !DISPLAY_CATEGORIES.includes(email.category)) {
          return false;
        }
        const matchesCategory = !category || category === 'all' || email.category === category;
        const query = String(search || '').trim().toLowerCase();
        const matchesSearch =
          !query ||
          String(email.subject).toLowerCase().includes(query) ||
          String(email.body).toLowerCase().includes(query) ||
          String(email.sender).toLowerCase().includes(query);

        return matchesCategory && matchesSearch;
      })
      .sort((left, right) => new Date(right.timestamp) - new Date(left.timestamp));
  }

  return Email.find(buildFilter({ category, search, includeOther })).sort({ timestamp: -1 }).lean();
}

async function searchEmailsByText(query, { limit = 10, includeOther = false } = {}) {
  if (!query || !String(query).trim()) {
    return [];
  }

  if (!isDatabaseAvailable()) {
    const normalized = String(query).toLowerCase();
    const all = await listEmails({ includeOther });
    return all.filter((email) => {
      const haystack = [email.subject, email.body, email.sender].join(' ').toLowerCase();
      return haystack.includes(normalized);
    }).slice(0, limit);
  }

  const filter = includeOther ? {} : { category: { $in: DISPLAY_CATEGORIES } };

  return Email.find({
    ...filter,
    $text: { $search: query }
  })
    .sort({ score: { $meta: 'textScore' }, timestamp: -1 })
    .limit(limit)
    .lean();
}

async function countByCategory() {
  if (!isDatabaseAvailable()) {
    const counts = { job: 0, rejection: 0, selection: 0, offer_letter: 0, other: 0 };

    for (const email of seedEmails) {
      const category = classifyEmail(email);
      if (ALL_CATEGORIES.includes(category)) {
        counts[category] += 1;
      }
    }

    return counts;
  }

  const aggregate = await Email.aggregate([
    {
      $group: {
        _id: '$category',
        total: { $sum: 1 }
      }
    }
  ]);

  const counts = { job: 0, rejection: 0, selection: 0, offer_letter: 0, other: 0 };

  for (const item of aggregate) {
    if (ALL_CATEGORIES.includes(item._id)) {
      counts[item._id] = item.total;
    }
  }

  return counts;
}

async function upsertEmails(emails) {
  if (!isDatabaseAvailable()) {
    return {
      inserted: emails.length,
      matched: 0,
      persisted: false
    };
  }

  const operations = emails.map((email) => ({
    updateOne: {
      filter: { gmailMessageId: email.gmailMessageId },
      update: {
        $set: {
          ...email,
          category: email.category || classifyEmail(email)
        }
      },
      upsert: true
    }
  }));

  if (operations.length === 0) {
    return { inserted: 0, matched: 0 };
  }

  const result = await Email.bulkWrite(operations, { ordered: false });
  return {
    inserted: result.upsertedCount || 0,
    matched: result.matchedCount || 0
  };
}

async function ensureSeedEmails() {
  if (!isDatabaseAvailable()) {
    return false;
  }

  const existingCount = await Email.countDocuments();

  if (existingCount > 0) {
    return false;
  }

  const seedDocs = seedEmails.map((email) => ({
    ...email,
    category: classifyEmail(email),
    combinedText: `${email.subject} ${email.body}`.trim()
  }));

  await Email.insertMany(seedDocs, { ordered: true });
  return true;
}

module.exports = {
  countByCategory,
  ensureSeedEmails,
  listEmails,
  searchEmailsByText,
  upsertEmails
};
