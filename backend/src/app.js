const cors = require('cors');
const express = require('express');
const morgan = require('morgan');

const authRoutes = require('./routes/authRoutes');
const emailRoutes = require('./routes/emailRoutes');
const systemRoutes = require('./routes/systemRoutes');

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(morgan('dev'));

app.use('/api/auth', authRoutes);
app.use('/api', emailRoutes);
app.use('/api', systemRoutes);

app.get('/api', (req, res) => {
  res.json({
    service: 'email-classifier-backend',
    routes: [
      'GET /api/health',
      'GET /api/auth/google/url',
      'GET /api/auth/google/callback?code=...',
      'GET /api/emails',
      'GET /api/emails/raw',
      'POST /api/emails/sync',
      'GET /api/categories',
      'POST /api/query'
    ]
  });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

app.use((err, req, res, next) => {
  res.status(500).json({
    error: 'Internal server error',
    message: err.message
  });
});

module.exports = app;
