const seedEmails = [
  {
    gmailMessageId: 'seed-1',
    threadId: 'seed-thread-1',
    subject: 'Congratulations, you have been selected for the next round',
    body: 'We are pleased to invite you to the next round of interviews for the Software Engineer role.',
    sender: 'hr@techcorp.com',
    timestamp: new Date('2026-04-22T08:00:00.000Z'),
    source: 'seed'
  },
  {
    gmailMessageId: 'seed-2',
    threadId: 'seed-thread-2',
    subject: 'Application status update',
    body: 'We regret to inform you that we will not be moving forward with your application at this time.',
    sender: 'careers@startup.io',
    timestamp: new Date('2026-04-21T10:30:00.000Z'),
    source: 'seed'
  },
  {
    gmailMessageId: 'seed-3',
    threadId: 'seed-thread-3',
    subject: 'Offer letter for Associate Developer position',
    body: 'Please find attached your offer letter and onboarding instructions.',
    sender: 'talent@globalsoft.com',
    timestamp: new Date('2026-04-20T14:45:00.000Z'),
    source: 'seed'
  },
  {
    gmailMessageId: 'seed-4',
    threadId: 'seed-thread-4',
    subject: 'Thank you for applying to Data Analyst role',
    body: 'We are reviewing your profile for the job opening and will get back to you shortly.',
    sender: 'recruitment@fintech.ai',
    timestamp: new Date('2026-04-19T09:15:00.000Z'),
    source: 'seed'
  }
];

module.exports = {
  seedEmails
};
