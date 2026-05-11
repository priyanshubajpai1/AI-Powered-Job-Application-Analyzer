const mongoose = require('mongoose');

const emailSchema = new mongoose.Schema(
  {
    gmailMessageId: {
      type: String,
      index: true,
      unique: true,
      sparse: true
    },
    threadId: {
      type: String,
      index: true
    },
    subject: {
      type: String,
      required: true,
      trim: true
    },
    body: {
      type: String,
      required: true,
      trim: true
    },
    combinedText: {
      type: String,
      default: ''
    },
    embedding: {
      type: [Number],
      default: undefined
    },
    sender: {
      type: String,
      required: true,
      trim: true
    },
    category: {
      type: String,
      enum: ['job', 'rejection', 'selection', 'offer_letter', 'other'],
      default: 'other',
      index: true
    },
    timestamp: {
      type: Date,
      required: true,
      index: true
    },
    source: {
      type: String,
      enum: ['gmail', 'seed'],
      default: 'gmail'
    },
    labels: {
      type: [String],
      default: []
    }
  },
  {
    timestamps: true
  }
);

emailSchema.index({ subject: 'text', body: 'text', sender: 'text', combinedText: 'text' });

module.exports = mongoose.model('Email', emailSchema);
