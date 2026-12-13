// The stock Expo Metro configuration. Add an option here only when something demonstrably needs it:
// the two projects are independent (no workspace hoisting), so the defaults are enough.
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

module.exports = config;
