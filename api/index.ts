// Vercel function entry (Expo Router server adapter) for the mobile API.
// The server-only Expo export writes route handlers to dist/server; static
// files such as .well-known/assetlinks.json are served from dist/client.
// See RELEASE.md §0 for deploy steps.
const { createRequestHandler } = require('expo-server/adapter/vercel');

module.exports = createRequestHandler({
  build: require('path').join(__dirname, '../dist/server'),
});
