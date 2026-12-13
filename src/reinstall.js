'use strict';

const patcher = require('./patcher');
const { stopSpotify, launchSpotify } = require('./update');

/**
 * Repair an install: put the original bundle back, then apply spicekit again
 * with the saved theme and plugins. No download, no settings lost.
 */
function run(opts = {}) {
  const status = patcher.status();
  if (!status.installed) throw new Error('Spotify was not found on this machine');

  const theme = (status.state && status.state.theme) || 'default';

  console.log('  stopping Spotify');
  stopSpotify();

  if (status.patched) {
    console.log('  restoring the original bundle');
    patcher.restore();
  }

  console.log(`  re-applying theme "${theme}"`);
  const applied = patcher.apply({ theme });

  if (!opts.noRestart) launchSpotify();

  return {
    theme: applied.theme,
    extensions: applied.extensions,
    wasPatched: status.patched,
    restarted: !opts.noRestart,
  };
}

module.exports = { run };
