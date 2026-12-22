'use strict';

const discord = require('./discord');
const patcher = require('./patcher');
const { stopSpotify, launchSpotify } = require('./update');

function memberMessage(member) {
  if (!member || !member.linked) {
    return 'spicekit requires a verified Discord account. Run `spicekit login` first (join ' +
      discord.INVITE +
      ').';
  }
  if (member.reason === 'not_in_server') {
    return 'This Discord account is not in the spicekit server. Join ' +
      discord.INVITE +
      ', then run `spicekit login` and try again.';
  }
  if (member.reason === 'offline') {
    return 'Could not verify your Discord membership right now. Connect to the internet and try again.';
  }
  return 'Your Discord login is missing or expired. Run `spicekit login` to verify you are in ' +
    discord.INVITE +
    ', then try again.';
}

/**
 * Repair an install: put the original bundle back, then apply spicekit again
 * with the saved theme and plugins. No download, no settings lost.
 */
async function run(opts = {}) {
  const status = patcher.status();
  if (!status.installed) throw new Error('Spotify was not found on this machine');
  const member = await discord.verify();
  if (!member.ok) throw new Error(memberMessage(member));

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
