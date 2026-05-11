const mongoose = require('mongoose');

const oAuthTokenSchema = new mongoose.Schema(
  {
    provider: {
      type: String,
      default: 'google',
      index: true
    },
    accessToken: {
      type: String,
      default: ''
    },
    refreshToken: {
      type: String,
      default: ''
    },
    scope: {
      type: String,
      default: ''
    },
    expiryDate: {
      type: Number,
      default: null
    },
    emailAddress: {
      type: String,
      default: ''
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model('OAuthToken', oAuthTokenSchema);
