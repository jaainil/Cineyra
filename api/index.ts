// Vercel function entry (Expo Router server adapter).
// All non-static requests are rewritten here by vercel.json; static client
// assets are served from dist/client. See RELEASE.md §0 for deploy steps.
const { createRequestHandler } = require('expo-server/adapter/vercel');

module.exports = createRequestHandler({
  build: require('path').join(__dirname, '../dist/server'),
});
