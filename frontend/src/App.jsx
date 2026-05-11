import { useEffect, useMemo, useState } from 'react';

const CONFIGURED_API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000';
const FALLBACK_API_BASE_URLS = ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:3002', 'http://localhost:3003'];

const CATEGORY_LABELS = {
  job: 'Job',
  rejection: 'Rejection',
  selection: 'Selection',
  offer_letter: 'Offer Letter',
  other: 'Other'
};

function formatDate(value) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  }).format(new Date(value));
}

function normalizeWhitespace(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function getBodyPreview(body, maxLength = 280) {
  const text = normalizeWhitespace(body);

  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, maxLength)}...`;
}

async function resolveBackendBaseUrl() {
  const candidates = [
    CONFIGURED_API_BASE_URL,
    ...FALLBACK_API_BASE_URLS.filter((url) => url !== CONFIGURED_API_BASE_URL)
  ];

  for (const baseUrl of candidates) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);

      if (!response.ok) {
        continue;
      }

      const payload = await response.json();

      if (payload.status === 'ok') {
        return baseUrl;
      }
    } catch (error) {
      // Try the next candidate.
    }
  }

  return CONFIGURED_API_BASE_URL;
}

async function fetchJson(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, options);
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(payload.error || payload.message || `Request failed (${response.status})`);
  }

  return payload;
}

export default function App() {
  const [apiBaseUrl, setApiBaseUrl] = useState(CONFIGURED_API_BASE_URL);
  const [initializing, setInitializing] = useState(true);
  const [emails, setEmails] = useState([]);
  const [counts, setCounts] = useState({ job: 0, rejection: 0, selection: 0, offer_letter: 0, other: 0 });
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('Did I receive any offer letter?');
  const [answer, setAnswer] = useState('Ask a question to summarize your inbox.');
  const [matches, setMatches] = useState([]);
  const [loadingEmails, setLoadingEmails] = useState(true);
  const [loadingAnswer, setLoadingAnswer] = useState(false);
  const [loadingSync, setLoadingSync] = useState(false);
  const [loadingConnect, setLoadingConnect] = useState(false);
  const [backendStatus, setBackendStatus] = useState('checking');
  const [oauthEnabled, setOauthEnabled] = useState(false);
  const [oauthConnected, setOauthConnected] = useState(false);
  const [oauthEmail, setOauthEmail] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const totalEmails = useMemo(
    () => Object.values(counts).reduce((sum, value) => sum + Number(value || 0), 0),
    [counts]
  );

  async function loadStatus(baseUrl = apiBaseUrl) {
    try {
      const [healthPayload, authPayload] = await Promise.all([
        fetchJson(baseUrl, '/api/health'),
        fetchJson(baseUrl, '/api/auth/google/status')
      ]);

      setBackendStatus(healthPayload.status === 'ok' ? 'online' : 'degraded');
      setOauthEnabled(Boolean(authPayload.configured));
      setOauthConnected(Boolean(authPayload.connected));
      setOauthEmail(authPayload.emailAddress || '');
    } catch (statusError) {
      setBackendStatus('offline');
      setOauthEnabled(false);
      setOauthConnected(false);
      setOauthEmail('');
    }
  }

  function consumeOAuthCallback() {
    const params = new URLSearchParams(window.location.search);
    const oauthState = params.get('oauth');
    const oauthMessage = params.get('message');
    const oauthEmail = params.get('email');

    if (oauthState === 'success') {
      setSuccess(oauthMessage || 'Google OAuth completed successfully.');
      setError('');
      loadStatus();
      loadEmails(selectedCategory, search);
    }

    if (oauthState === 'error') {
      setError(oauthMessage || 'Google OAuth failed.');
      setSuccess('');
    }

    if (oauthState) {
      params.delete('oauth');
      params.delete('message');
      params.delete('email');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, document.title, nextUrl);
    }

    if (oauthEmail) {
      setSuccess((currentMessage) => {
        const baseMessage = currentMessage || 'Google OAuth completed successfully.';
        return `${baseMessage} Connected account: ${oauthEmail}.`;
      });
    }
  }

  async function loadEmails(category = selectedCategory, searchValue = search, baseUrl = apiBaseUrl) {
    setLoadingEmails(true);
    setError('');

    try {
      const params = new URLSearchParams();

      if (category !== 'all') {
        params.set('category', category);
      }

      if (searchValue.trim()) {
        params.set('search', searchValue.trim());
      }

      const payload = await fetchJson(baseUrl, `/api/emails?${params.toString()}`);

      setEmails(payload.emails || []);

      const countsPayload = await fetchJson(baseUrl, '/api/categories');
      setCounts(countsPayload);
    } catch (fetchError) {
      setError(`Could not load emails from the backend. ${fetchError.message}`);
    } finally {
      setLoadingEmails(false);
    }
  }

  useEffect(() => {
    async function initializeApp() {
      const detectedBaseUrl = await resolveBackendBaseUrl();
      setApiBaseUrl(detectedBaseUrl);
      await loadStatus(detectedBaseUrl);
      await loadEmails('all', '', detectedBaseUrl);
      consumeOAuthCallback();
      setInitializing(false);
    }

    initializeApp();
  }, []);

  // Poll the backend every 30 seconds so newly auto-synced emails appear without
  // the user having to click "Sync Emails" manually.
  useEffect(() => {
    if (initializing) {
      return;
    }

    const interval = setInterval(() => {
      loadEmails(selectedCategory, search);
    }, 30_000);

    return () => clearInterval(interval);
  }, [initializing, selectedCategory, search, apiBaseUrl]);

  async function handleQuerySubmit(event) {
    event.preventDefault();
    setLoadingAnswer(true);
    setError('');
    setSuccess('');

    try {
      const payload = await fetchJson(apiBaseUrl, '/api/query', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ query })
      });

      setAnswer(payload.answer || 'No answer returned.');
      setMatches(payload.matches || []);
    } catch (fetchError) {
      setError(`Could not complete query. ${fetchError.message}`);
    } finally {
      setLoadingAnswer(false);
    }
  }

  function handleCategoryClick(category) {
    setSelectedCategory(category);
    loadEmails(category, search);
  }

  function handleSearchSubmit(event) {
    event.preventDefault();
    loadEmails(selectedCategory, search);
  }

  async function handleSyncEmails() {
    setLoadingSync(true);
    setError('');
    setSuccess('');

    try {
      const payload = await fetchJson(apiBaseUrl, '/api/emails/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ maxResults: 25 })
      });

      setSuccess(`Synced ${payload.synced || 0} emails from Gmail.`);
      await loadEmails(selectedCategory, search);
    } catch (syncError) {
      setError(`Gmail sync failed. ${syncError.message}`);
    } finally {
      setLoadingSync(false);
    }
  }

  async function handleConnectGmail() {
    setLoadingConnect(true);
    setError('');
    setSuccess('');

    try {
      const payload = await fetchJson(apiBaseUrl, '/api/auth/google/url');

      window.location.assign(payload.url);
      setSuccess('Redirecting to Google sign-in. You will return here after authorization.');
    } catch (connectError) {
      setError(`Google OAuth is not ready yet. ${connectError.message}`);
    } finally {
      setLoadingConnect(false);
    }
  }

  return (
    <div className="shell">
      <div className="orb orb-one" />
      <div className="orb orb-two" />

      <main className="dashboard">
        <section className="hero card">
          <div>
            <p className="eyebrow">Email Intelligence</p>
            <h1>Track job emails and ask questions with AI.</h1>
            <p className="subtitle">
              A lightweight dashboard for classifying incoming emails into job, rejection,
              selection, and offer letter categories.
            </p>
          </div>

          <div className="hero-side">
            <div className="status-stack">
              <div className="status-chip status-chip-primary">Backend: {backendStatus}</div>
              <div className="status-chip">API: {apiBaseUrl}</div>
              <div className="status-chip">
                OAuth: {!oauthEnabled ? 'not configured' : oauthConnected ? 'connected' : 'configured'}
              </div>
              {oauthEmail ? <div className="status-chip">Account: {oauthEmail}</div> : null}
            </div>

            <div className="hero-stats">
              <div>
                <span>Total</span>
                <strong>{totalEmails}</strong>
              </div>
              <div>
                <span>Selection</span>
                <strong>{counts.selection}</strong>
              </div>
              <div>
                <span>Offers</span>
                <strong>{counts.offer_letter}</strong>
              </div>
            </div>
          </div>
        </section>

        <section className="controls card">
          <div className="controls-row">
            <form className="search-bar" onSubmit={handleSearchSubmit}>
              <input
                type="search"
                placeholder="Search subject, sender, or body"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <button type="submit">Search</button>
            </form>

            <div className="action-row">
              <button type="button" className="secondary-button" onClick={handleConnectGmail} disabled={loadingConnect}>
                {loadingConnect ? 'Opening...' : 'Connect Gmail'}
              </button>
              <button type="button" className="secondary-button" onClick={handleSyncEmails} disabled={loadingSync}>
                {loadingSync ? 'Syncing...' : 'Sync Emails'}
              </button>
            </div>
          </div>

          <div className="chips">
            <button
              className={selectedCategory === 'all' ? 'chip active' : 'chip'}
              onClick={() => handleCategoryClick('all')}
              type="button"
            >
              All
            </button>
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
              <button
                key={key}
                className={selectedCategory === key ? 'chip active' : 'chip'}
                onClick={() => handleCategoryClick(key)}
                type="button"
              >
                {label} <span>{counts[key] || 0}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="grid-layout">
          <div className="card query-panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">AI Query</p>
                <h2>Ask a question about your inbox</h2>
              </div>
            </div>

            <form onSubmit={handleQuerySubmit} className="query-form">
              <textarea
                rows="4"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Example: Did I receive any offer letter?"
              />
              <button type="submit" disabled={loadingAnswer}>
                {loadingAnswer ? 'Thinking...' : 'Get Answer'}
              </button>
            </form>

            <div className="answer-box">
              <p>{answer}</p>
              {matches.length > 0 ? (
                <div className="match-list">
                  <h3>Relevant emails</h3>
                  {matches.map((email) => (
                    <article key={email._id || email.gmailMessageId || email.id} className="match-item">
                      <strong>{email.subject}</strong>
                      <span>{email.sender}</span>
                    </article>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="card inbox-panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Inbox</p>
                <h2>Email list</h2>
              </div>
              <span className="status">
                {loadingEmails ? 'Loading' : `${emails.length} items`}
                {oauthConnected && !loadingEmails ? ' · auto-sync on' : ''}
              </span>
            </div>

            {initializing ? <div className="status-banner">Initializing dashboard...</div> : null}

            {error ? <div className="error-banner">{error}</div> : null}
            {success ? <div className="success-banner">{success}</div> : null}

            <div className="email-list">
              {emails.map((email) => (
                <article className="email-item" key={email._id || email.gmailMessageId || email.id}>
                  <div className="email-topline">
                    <strong>{email.subject}</strong>
                    <span className={`tag tag-${email.category}`}>{CATEGORY_LABELS[email.category]}</span>
                  </div>
                  <p>{getBodyPreview(email.body)}</p>
                  <div className="email-meta">
                    <span>{email.sender}</span>
                    <span>{formatDate(email.timestamp)}</span>
                  </div>
                </article>
              ))}

              {!loadingEmails && emails.length === 0 ? (
                <div className="empty-state">No emails match the current filters.</div>
              ) : null}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
