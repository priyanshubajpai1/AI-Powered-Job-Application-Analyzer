const OFFER_STRONG = [
  'offer letter',
  'offer of employment',
  'employment offer',
  'we are pleased to offer you',
  'we are delighted to offer you',
  'appointment letter',
  'joining date',
  'start date',
  'ctc',
  'compensation package',
  'salary offer',
  'offer attachment'
];

const SELECTION_KEYWORDS = [
  'shortlisted',
  'selected for next round',
  'selected for the next round',
  'passed the assessment',
  'cleared the interview',
  'next round',
  'interview invite',
  'interview invitation',
  'final round',
  'hr round'
];

const REJECTION_KEYWORDS = [
  'regret to inform',
  'we will not be proceeding',
  'not moving forward',
  'not selected',
  'rejected',
  'unable to proceed',
  'declined'
];

const JOB_KEYWORDS = [
  'we are hiring',
  'hiring for',
  'open position',
  'job opening',
  'job opportunity',
  'job role',
  'position available',
  'internship',
  'apply now',
  'application open',
  'recruiter'
];

const NEWSLETTER_HINTS = [
  'newsletter',
  'digest',
  'weekly',
  'top jobs',
  'job alert',
  'job alerts',
  'unsubscribe',
  'view this post on the web',
  'manage preferences',
  'promotion',
  'sponsored',
  'marketing',
  'sale',
  'offer ends',
  'limited time',
  'creator',
  'community update'
];

const NEWSLETTER_SENDERS = [
  'linkedin.com',
  'substack.com',
  'medium.com',
  'redditmail.com',
  'unstop.news',
  'unstop',
  'mailers',
  'unstop.news',
  'mailers',
  'noreply',
  'no-reply'
];

const PROMO_SUBJECT_HINTS = [
  'rewards',
  'win',
  'giveaway',
  'discount',
  'coupon',
  'free',
  'offer ends',
  'limited time',
  'top jobs',
  'this week'
];

function normalize(value) {
  return String(value || '').toLowerCase();
}

function includesAny(content, keywords) {
  return keywords.some((keyword) => content.includes(keyword));
}

function isNewsletterOrPromo(subject, body, sender) {
  const haystack = normalize([subject, body, sender].filter(Boolean).join(' '));

  if (includesAny(haystack, NEWSLETTER_HINTS)) {
    return true;
  }

  if (NEWSLETTER_SENDERS.some((token) => normalize(sender).includes(token))) {
    return true;
  }

  return PROMO_SUBJECT_HINTS.some((token) => normalize(subject).includes(token));
}

function isLikelyCompanySender(sender) {
  const value = normalize(sender);

  if (!value) {
    return false;
  }

  const blocked = ['noreply', 'no-reply', 'newsletter', 'digest', 'updates', 'mailer', 'alerts', 'marketing'];
  if (blocked.some((token) => value.includes(token))) {
    return false;
  }

  return /@[^\s>]+\.[a-z]{2,}/i.test(sender);
}

function classifyEmail(email) {
  const subject = normalize(email.subject);
  const body = normalize(email.body);
  const sender = normalize(email.sender);
  const content = [subject, body, sender].filter(Boolean).join(' ');

  if (isNewsletterOrPromo(subject, body, sender)) {
    return 'other';
  }

  const strongOffer = includesAny(content, OFFER_STRONG);
  const hasComp = /\b(ctc|compensation|salary|stipend|package)\b/.test(content);
  const hasJoin = /\b(joining date|start date|onboarding|joining)\b/.test(content);

  if (strongOffer && (hasComp || hasJoin) && isLikelyCompanySender(email.sender)) {
    return 'offer_letter';
  }

  if (includesAny(content, REJECTION_KEYWORDS)) {
    return 'rejection';
  }

  if (includesAny(content, SELECTION_KEYWORDS)) {
    return 'selection';
  }

  if (includesAny(content, JOB_KEYWORDS)) {
    return 'job';
  }

  return 'other';
}

module.exports = {
  classifyEmail,
  normalize
};
