'use strict';

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const firebaseSync = read('firebase-sync.js');
const localSync = read('local-sync.js');
const printer = read('printer-settings.js');
const upgrade = read('upgrade.js');
const app = read('app.js');
const firebaseConfig = JSON.parse(read('firebase.json'));
const deployWorkflow = read('.github/workflows/deploy-firebase-security.yml');
const index = read('index.html');
const sw = read('sw.js');

test('index and service worker use one cache-busting version', () => {
  const versions = [...index.matchAll(/\?v=(\d+)/g)].map((m) => m[1]);
  assert.ok(versions.length > 0);
  assert.equal(new Set(versions).size, 1, 'all index assets must use one version');
  const version = versions[0];
  assert.match(sw, new RegExp(`const V = '\\\\?v=${version}';`));
  assert.match(sw, new RegExp(`ashour-pos-v${version}\\b`));
});

test('delta queries use a safe overlap instead of strict greater-than', () => {
  assert.match(firebaseSync, /where\('_serverTs', '>=', new Date\(Math\.max\(0, lastTs - 5000\)\)\)/);
  assert.doesNotMatch(firebaseSync, /where\('_serverTs', '>', new Date\(lastTs\)\)/);
});

test('local sync fingerprint compares the complete cleaned record', () => {
  assert.match(localSync, /_fp\(clean\)\s*\{[\s\S]*?return JSON\.stringify\(clean\);/);
});

test('blocked cloud records are not automatically retried or counted as pending', () => {
  assert.match(firebaseSync, /if \(!item \|\| item\.id == null \|\| item\._cloudBlocked\) return;/);
  assert.match(firebaseSync, /it\._isDirty && !it\._cloudBlocked/);
  assert.match(firebaseSync, /failed\.item\._cloudFail >= 3/);
});

test('archive operations use Firebase client SDK and typed delete confirmation without callable functions', () => {
  assert.match(app, /async function confirmArchiveDeletion/);
  assert.match(app, /inputPlaceholder:.*حذف/);
  assert.match(app, /inputValidator:\s*value\s*=>\s*String\(value \|\| ''\)\.trim\(\) === 'حذف'/);
  assert.doesNotMatch(app, /askArchivePin|ensureArchivePinConfigured|checkLocalArchivePin|saveLocalArchivePin|getLocalArchivePin|archivePinStorageKey|pin_authorized_archive|PBKDF2-SHA256/);
  assert.match(app, /async function executePendingArchive/);
  assert.match(app, /db\.runTransaction/);
  assert.match(app, /db\.batch\(\)/);
  assert.match(upgrade, /requestSecureArchive\('clients'/);
  assert.match(upgrade, /requestSecureArchive\('invoices'/);
  assert.doesNotMatch(app, /firebase\.functions|httpsCallable/);
  assert.doesNotMatch(firebaseSync, /firebase\.functions|httpsCallable/);
});

test('historical invoices are not filtered by the denormalized remaining field', () => {
  assert.match(firebaseSync, /oldQuery = colRef\.where\('ts', '<', cutoff\)\.orderBy\('ts', 'asc'\)\.limit\(400\)/);
  assert.doesNotMatch(firebaseSync, /colRef\.where\('remaining', '>', 0\)/);
});

test('printer settings panel is mounted during page load', () => {
  assert.match(printer, /window\.addEventListener\('load',[\s\S]*?mountPanel\(\)/);
});

test('Firebase project is not configured to deploy Cloud Functions', () => {
  assert.equal(firebaseConfig.functions, undefined);
  assert.match(deployWorkflow, /Deploy Firestore Security Rules only/);
  assert.doesNotMatch(deployWorkflow, /Deploy Cloud Functions|--only functions/);
});


test('delta sync performs one legacy sweep for documents missing server timestamps', () => {
  assert.ok(firebaseSync.includes('ashour_legacy_server_ts_sweep_v1_'));
  assert.ok(firebaseSync.includes('const needsLegacySweep = lastTs > 0 && !legacySweepDone'));
  assert.ok(firebaseSync.includes('if (needsLegacySweep) {'));
});

test('destructive cloud replacement and wipe are blocked without server authorization', () => {
  assert.match(firebaseSync, /async pushFullReplace\(data\)\s*\{\s*throw new Error/);
  assert.match(firebaseSync, /async wipeAllCloud\(\)\s*\{\s*throw new Error/);
  assert.doesNotMatch(firebaseSync, /firebase\.functions|httpsCallable|authorizeCloudWipe/);
});

test('desktop print detection is shared across cloud, local, and printer settings paths', () => {
  assert.ok(firebaseSync.includes('window.isAshourDesktopPrintHost ='));
  assert.ok(localSync.includes('window.isAshourDesktopPrintHost()'));
  assert.ok(printer.includes('window.isAshourDesktopPrintHost()'));
});
