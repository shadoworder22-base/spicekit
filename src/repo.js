'use strict';

// Every published build lives in this repo. Installs made with the old
// account URL still carry that name in install.json, and local/ZIP installs
// have no repo at all; both fall back here so the update check keeps working.
const CANONICAL_REPO = 'shadoworder22-base/spicekit';
const LEGACY_REPOS = new Set(['adrianokokunja012-debug/spicekit']);

function normalizeRepo(value) {
  const repo = typeof value === 'string' ? value.trim() : '';
  if (!repo || LEGACY_REPOS.has(repo.toLowerCase())) return CANONICAL_REPO;
  return repo;
}

module.exports = { CANONICAL_REPO, normalizeRepo };
