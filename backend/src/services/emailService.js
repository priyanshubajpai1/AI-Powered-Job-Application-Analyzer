const { sampleEmails } = require('../data/sampleEmails');

const CATEGORY_RULES = [
  {
    category: 'offer_letter',
    keywords: ['offer letter', 'offer', 'compensation', 'onboarding', 'joining formalities']
  },
  {
    category: 'selection',
    keywords: ['selected', 'congratulations', 'next round', 'shortlisted', 'interview invite']
  },
  {
    category: 'rejection',
    keywords: ['regret', 'not moving forward', 'rejected', 'unable to proceed', 'declined']
  },
  {
    category: 'job',
    keywords: ['job opening', 'job role', 'position', 'apply', 'application', 'hiring']
  }
];

function normalize(value) {
  return String(value || '').toLowerCase();
}

function classifyEmail(email) {
  const content = normalize(`${email.subject} ${email.body} ${email.sender}`);

  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((keyword) => content.includes(keyword))) {
      return rule.category;
    }
  }

  return 'job';
}

function getEnrichedEmails() {
  return sampleEmails
    .map((email) => ({
      ...email,
      category: classifyEmail(email)
    }))
    .sort((left, right) => new Date(right.timestamp) - new Date(left.timestamp));
}

function filterEmails({ category, search }) {
  const query = normalize(search);

  return getEnrichedEmails().filter((email) => {
    const categoryMatch = !category || email.category === category;
    const searchMatch =
      !query ||
      normalize(email.subject).includes(query) ||
      normalize(email.body).includes(query) ||
      normalize(email.sender).includes(query);

    return categoryMatch && searchMatch;
  });
}

function buildPrompt(query, emails) {
  const context = emails
    .map((email) => `- [${email.category}] ${email.subject} | ${email.sender} | ${email.body}`)
    .join('\n');

  return [
    'You are an assistant that answers questions using the user\'s email history.',
    'Keep the response short, factual, and grounded in the supplied emails.',
    `Question: ${query}`,
    'Relevant emails:',
    context || 'No relevant emails were found.',
    'Answer:'
  ].join('\n');
}

function findRelevantEmails(query, emails) {
  const normalizedQuery = normalize(query);
  const stopwords = new Set([
    'a',
    'an',
    'and',
    'are',
    'did',
    'do',
    'for',
    'had',
    'has',
    'have',
    'i',
    'in',
    'is',
    'it',
    'me',
    'my',
    'of',
    'on',
    'or',
    'receive',
    'that',
    'the',
    'to',
    'was',
    'were',
    'what',
    'which',
    'you',
    'your'
  ]);
  const tokens = normalizedQuery
    .split(/[^a-z0-9_]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 2 && !stopwords.has(token));

  if (tokens.length === 0) {
    return [];
  }

  return emails.filter((email) => {
    const content = normalize(`${email.subject} ${email.body} ${email.sender} ${email.category}`);
    const matchedTokens = tokens.filter((token) => content.includes(token));
    const categoryMatch = email.category === 'offer_letter' && normalizedQuery.includes('offer letter');

    return categoryMatch || matchedTokens.length > 0;
  });
}

async function askOllama(query, emails, config) {
  const prompt = buildPrompt(query, emails);
  const controller = new AbortController();
  const timeoutMs = Number(config.timeoutMs) || 120000;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${config.url.replace(/\/$/, '')}/api/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: config.model,
        prompt,
        stream: false,
        options: {
          temperature: Number(config.temperature) || 0.1
        }
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`Ollama returned ${response.status}`);
    }

    const payload = await response.json();
    return payload.response?.trim() || '';
  } finally {
    clearTimeout(timeout);
  }
}

async function answerQuery(query, config) {
  const emails = getEnrichedEmails();
  const relevantEmails = findRelevantEmails(query, emails);

  if (!query || !query.trim()) {
    return {
      answer: 'Please enter a question about your emails.',
      matches: []
    };
  }

  if (relevantEmails.length === 0) {
    return {
      answer: 'No matching emails were found for that question.',
      matches: []
    };
  }

  try {
    const answer = await askOllama(query, relevantEmails, config);

    if (answer) {
      return {
        answer,
        matches: relevantEmails
      };
    }
  } catch (error) {
    return {
      answer: `I found ${relevantEmails.length} relevant email(s), but the local AI service is unavailable right now.`,
      matches: relevantEmails,
      fallbackError: error.message
    };
  }

  return {
    answer: `I found ${relevantEmails.length} relevant email(s), but no AI response was generated.`,
    matches: relevantEmails
  };
}

function getCategoryCounts() {
  const counts = { job: 0, rejection: 0, selection: 0, offer_letter: 0 };

  for (const email of getEnrichedEmails()) {
    counts[email.category] += 1;
  }

  return counts;
}

module.exports = {
  answerQuery,
  classifyEmail,
  filterEmails,
  getCategoryCounts,
  getEnrichedEmails
};
