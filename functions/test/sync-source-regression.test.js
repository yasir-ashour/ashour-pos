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
const cloudFunctions = read('functions/index.js');
const index = read('index.html');
const sw = read('sw.js');

test('index and service worker use one cache-busting version', () => {
  const versions = [...index.matchAll(/\?v=(\d+)/g)].map((m) => m[1]);
  assert.ok(versions.length > 0);
  assert.deepEqual([...new Set(versions)], ['188']);
  assert.match(sw, /const V = '\?v=188';/);
  assert.match(sw, /ashour-pos-v188/);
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

test('full cloud replacement is authorized by the server before setting wipeLock', () => {
  const auth = firebaseSync.indexOf("await authorizeReplace({ pin, epoch, mode: 'replace' })");
  const lock = firebaseSync.indexOf('await this._settingsRef(uid).set({', auth);
  assert.ok(auth >= 0 && lock > auth);
  assert.match(firebaseSync.slice(lock, lock + 500), /wipeAuthorized: true/);
  assert.match(cloudFunctions, /const mode = requestedMode === 'replace' \? 'replace' : 'clear';/);
});

test('historical invoices are not filtered by the denormalized remaining field', () => {
  assert.match(firebaseSync, /oldQuery = colRef\.where\('ts', '<', cutoff\)\.orderBy\('ts', 'asc'\)\.limit\(400\)/);
  assert.doesNotMatch(firebaseSync, /colRef\.where\('remaining', '>', 0\)/);
});

test('printer settings panel is mounted during page load', () => {
  assert.match(printer, /window\.addEventListener\('load',[\s\S]*?mountPanel\(\)/);
});

test('client and invoice deletion use the PIN-protected archive callable', () => {
  assert.match(upgrade, /requestSecureArchive\('clients'/);
  assert.match(upgrade, /requestSecureArchive\('invoices'/);
  assert.match(cloudFunctions, /'clients', 'invoices'/);
});


test('delta sync performs one legacy sweep for documents missing server timestamps', () => {
  assert.ok(firebaseSync.includes('ashour_legacy_server_ts_sweep_v1_'));
  assert.ok(firebaseSync.includes('const needsLegacySweep = lastTs > 0 && !legacySweepDone'));
  assert.ok(firebaseSync.includes('if (needsLegacySweep) {'));
});

test('full replacement reads the sync queue once and merges that snapshot once', () => {
  const start = firebaseSync.indexOf('async pushFullReplace(data)');
  const end = firebaseSync.indexOf('\n  async ', start + 10);
  const body = firebaseSync.slice(start, end > start ? end : undefined);
  assert.equal(body.split('getSyncQueue()').length - 1, 1);
  assert.ok(body.includes('const queuedOps ='));
});

test('desktop print detection is shared across cloud, local, and printer settings paths', () => {
  assert.ok(firebaseSync.includes('window.isAshourDesktopPrintHost ='));
  assert.ok(localSync.includes('window.isAshourDesktopPrintHost()'));
  assert.ok(printer.includes('window.isAshourDesktopPrintHost()'));
});
