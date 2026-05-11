async function askOllama({ url, model, temperature, timeoutMs }, prompt) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${String(url).replace(/\/$/, '')}/api/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        prompt,
        stream: false,
        options: {
          temperature
        }
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`Ollama returned ${response.status}`);
    }

    const payload = await response.json();
    return String(payload.response || '').trim();
  } finally {
    clearTimeout(timeout);
  }
}

async function embedText({ url, embedModel, timeoutMs }, text) {
  if (!text || !text.trim()) {
    return [];
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${String(url).replace(/\/$/, '')}/api/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: embedModel,
        prompt: text
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`Ollama embeddings returned ${response.status}`);
    }

    const payload = await response.json();
    return Array.isArray(payload.embedding) ? payload.embedding : [];
  } finally {
    clearTimeout(timeout);
  }
}

const MAX_MATCHES = 8;
const MAX_BODY_CHARS = 1500;

function trimBody(value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();

  if (text.length <= MAX_BODY_CHARS) {
    return text;
  }

  return `${text.slice(0, MAX_BODY_CHARS)}...`;
}

function buildPrompt(query, emails) {
  const context = emails
    .map((email, i) => [
      `--- Email ${i + 1} ---`,
      `Subject: ${email.subject}`,
      `From: ${email.sender}`,
      `Body: ${trimBody(email.body)}`
    ].join('\n'))
    .join('\n\n');

  return [
    'You are an email assistant. Read the emails below carefully and answer the question.',
    'Extract the answer directly from the email content — look in the subject, sender, and body.',
    'Give a concise, direct answer. If the answer truly cannot be found in any email, say: "Not found in emails".',
    '',
    'EMAILS:',
    context || 'No matching emails were found.',
    '',
    `QUESTION: ${query}`,
    'ANSWER:'
  ].join('\n');
}

function cosineSimilarity(vectorA, vectorB) {
  if (!vectorA.length || vectorA.length !== vectorB.length) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < vectorA.length; i += 1) {
    const a = vectorA[i];
    const b = vectorB[i];
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }

  if (!normA || !normB) {
    return 0;
  }

  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function getRelevantEmails(query, emails) {
  const normalizedQuery = String(query || '').toLowerCase();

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
    'received',
    'mail',
    'email',
    'emails',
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

  const fromIndex = normalizedQuery.indexOf('from ');
  const senderHint = fromIndex >= 0 ? normalizedQuery.slice(fromIndex + 5).trim() : '';
  const senderTokens = senderHint
    ? senderHint.split(/[^a-z0-9_]+/).filter((token) => token.length > 2 && !stopwords.has(token))
    : [];

  let requiredCategory = '';

  if (normalizedQuery.includes('offer letter') || normalizedQuery.includes('offer of employment') || normalizedQuery.includes('employment offer')) {
    requiredCategory = 'offer_letter';
  } else if (normalizedQuery.includes('rejection') || normalizedQuery.includes('reject')) {
    requiredCategory = 'rejection';
  } else if (normalizedQuery.includes('selection') || normalizedQuery.includes('selected') || normalizedQuery.includes('shortlist')) {
    requiredCategory = 'selection';
  } else if (normalizedQuery.includes('job') || normalizedQuery.includes('hiring') || normalizedQuery.includes('opening') || normalizedQuery.includes('internship')) {
    requiredCategory = 'job';
  }

  return emails.filter((email) => {
    if (requiredCategory && email.category !== requiredCategory) {
      return false;
    }

    const haystack = [email.subject, email.body, email.sender].join(' ').toLowerCase();

    if (!tokens.length) {
      return false;
    }

    const senderValue = String(email.sender || '').toLowerCase();
    const tokenMatches = tokens.filter((token) => haystack.includes(token));
    const senderMatch = tokens.some((token) => senderValue.includes(token));

    if (senderTokens.length > 0) {
      return senderTokens.some((token) => senderValue.includes(token));
    }

    return senderMatch || tokenMatches.length > 0;
  });
}

async function answerEmailQuery(query, emails, ollamaConfig) {
  const matches = getRelevantEmails(query, emails)
    .sort((left, right) => new Date(right.timestamp) - new Date(left.timestamp))
    .slice(0, MAX_MATCHES);

  if (!query || !query.trim()) {
    return { answer: 'Please enter a question about your emails.', matches: [] };
  }

  if (matches.length === 0) {
    return { answer: 'No matching emails were found for that question.', matches: [] };
  }

  try {
    const prompt = buildPrompt(query, matches);
    const answer = await askOllama(ollamaConfig, prompt);

    if (answer) {
      return { answer, matches };
    }
  } catch (error) {
    return {
      answer: `I found ${matches.length} relevant email(s), but the local AI service is unavailable right now.`,
      matches,
      fallbackError: error.message
    };
  }

  return {
    answer: `I found ${matches.length} relevant email(s), but no AI response was generated.`,
    matches
  };
}

async function answerEmailQueryWithContext(query, emails, ollamaConfig) {
  if (!query || !query.trim()) {
    return { answer: 'Please enter a question about your emails.', matches: [] };
  }

  if (!emails || emails.length === 0) {
    return { answer: 'Not found in emails', matches: [] };
  }

  try {
    const prompt = buildPrompt(query, emails);
    const answer = await askOllama(ollamaConfig, prompt);

    if (answer) {
      return { answer, matches: emails };
    }
  } catch (error) {
    return {
      answer: `I found ${emails.length} relevant email(s), but the local AI service is unavailable right now.`,
      matches: emails,
      fallbackError: error.message
    };
  }

  return {
    answer: `I found ${emails.length} relevant email(s), but no AI response was generated.`,
    matches: emails
  };
}

module.exports = {
  answerEmailQueryWithContext,
  answerEmailQuery,
  buildPrompt,
  cosineSimilarity,
  embedText,
  getRelevantEmails
};
