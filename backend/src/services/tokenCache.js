const fs = require('fs/promises');
const path = require('path');

const cachePath = path.resolve(__dirname, '../../.runtime/google-oauth.json');

async function readCachedTokens() {
  try {
    const raw = await fs.readFile(cachePath, 'utf8');
    const parsed = JSON.parse(raw);

    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
  } catch (error) {
    return null;
  }

  return null;
}

async function writeCachedTokens(tokens) {
  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  await fs.writeFile(cachePath, JSON.stringify(tokens, null, 2), 'utf8');
}

module.exports = {
  readCachedTokens,
  writeCachedTokens
};
