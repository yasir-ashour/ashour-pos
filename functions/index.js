
'use strict';

const crypto = require('node:crypto');
const admin = require('firebase-admin');
const { onCall, HttpsError } = require('firebase-functions/v2/https');

admin.initializeApp();
const db = admin.firestore();
const REGION = 'us-central1';
const MAX_PIN_ATTEMPTS = 5;
const LOCK_MS = 10 * 60 * 1000;
const PIN_KEY_BYTES = 64;
const ARCHIVABLE = new Set([
  'clients', 'invoices', 'payments', 'returns', 'purchases', 'companyPayments',
  'personDebts', 'dailyCloses', 'orders', 'directSales',
  'noInvoiceItems', 'refunds', 'heldInvoices', 'products', 'companies'
]);

function requireUid(request) {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
  }
  return request.auth.uid;
}

function cleanPin(value) {
  const pin = String(value == null ? '' : value);
  if (!/^\d{4}$/.test(pin)) {
    throw new HttpsError('invalid-argument', 'يجب أن يتكون رمز PIN من أربعة أرقام.');
  }
  return pin;
}

function makePinRecord(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, PIN_KEY_BYTES).toString('hex');
  return {
    salt,
    hash,
    algorithm: 'scrypt',
    keyLength: PIN_KEY_BYTES,
    attempts: 0,
    lockedUntil: 0,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
}

function verifyPin(pin, record) {
  if (!record || record.algorithm !== 'scrypt' || !record.salt || !record.hash) return false;
  try {
    const expected = Buffer.from(record.hash, 'hex');
    const actual = crypto.scryptSync(pin, record.salt, PIN_KEY_BYTES);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch (_) {
    return false;
  }
}

function pinRef(uid) {
  return db.doc(`users/${uid}/security/archivePin`);
}

function archiveRef(uid, collection, docId) {
  return db.doc(`users/${uid}/${collection}/${docId}`);
}

exports.getArchivePinStatus = onCall({ region: REGION }, async (request) => {
  const uid = requireUid(request);
  const snap = await pinRef(uid).get();
  const data = snap.exists ? (snap.data() || {}) : {};
  return { configured: snap.exists && data.algorithm === 'scrypt', companyProductArchiveMigrationDone: Number(data.companyProductArchiveMigrationVersion || 0) >= 1 };
});

exports.setArchivePin = onCall({ region: REGION, timeoutSeconds: 30 }, async (request) => {
  const uid = requireUid(request);
  const newPin = cleanPin(request.data && request.data.newPin);
  const oldPinRaw = request.data && request.data.oldPin;
  const oldPin = oldPinRaw == null || oldPinRaw === '' ? null : cleanPin(oldPinRaw);
  const ref = pinRef(uid);
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = Date.now();
    if (snap.exists) {
      const current = snap.data() || {};
      if (Number(current.lockedUntil) > now) {
        return { error: 'locked', lockedUntil: Number(current.lockedUntil) };
      }
      if (!oldPin || !verifyPin(oldPin, current)) {
        const attempts = Number(current.attempts || 0) + 1;
        const lockedUntil = attempts >= MAX_PIN_ATTEMPTS ? now + LOCK_MS : 0;
        tx.set(ref, { attempts: lockedUntil ? 0 : attempts, lockedUntil, updatedAt: now }, { merge: true });
        return { error: 'invalid-old-pin', attemptsRemaining: Math.max(0, MAX_PIN_ATTEMPTS - attempts), lockedUntil };
      }
    }
    const previous = snap.exists ? (snap.data() || {}) : {};
    const next = makePinRecord(newPin);
    next.createdAt = snap.exists ? Number(previous.createdAt || now) : now;
    next.updatedAt = now;
    next.companyProductArchiveMigrationVersion = Number(previous.companyProductArchiveMigrationVersion || 0);
    tx.set(ref, next);
    return { ok: true };
  });
  if (result.error === 'locked') {
    throw new HttpsError('resource-exhausted', 'تم إيقاف المحاولات مؤقتاً. حاول لاحقاً.', result);
  }
  if (result.error) {
    throw new HttpsError('permission-denied', 'رمز PIN الحالي غير صحيح.', result);
  }
  return { ok: true };
});

exports.archiveRecord = onCall({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const uid = requireUid(request);
  const data = request.data || {};
  const collection = String(data.collection || '');
  const docId = String(data.docId || '');
  const action = ['archive', 'cancel', 'replace', 'archive-company-product'].includes(data.action) ? data.action : 'archive';
  const productId = action === 'archive-company-product' ? String(data.productId || '') : '';
  const pin = cleanPin(data.pin);

  if (!ARCHIVABLE.has(collection) || !docId || docId.length > 180 || docId.includes('/')) {
    throw new HttpsError('invalid-argument', 'طلب الأرشفة غير صالح.');
  }
  if ((action === 'cancel' || action === 'replace') && collection !== 'invoices') {
    throw new HttpsError('invalid-argument', 'عملية الإلغاء متاحة للفواتير فقط.');
  }
  const replacementId = action === 'replace' ? String(data.replacementId || '') : '';
  if (action === 'replace' && (!replacementId || replacementId.length > 180 || replacementId.includes('/'))) {
    throw new HttpsError('invalid-argument', 'معرّف الفاتورة البديلة غير صالح.');
  }
  if (action === 'archive-company-product' && (collection !== 'companies' || !productId || productId.length > 180 || productId.includes('/'))) {
    throw new HttpsError('invalid-argument', 'معرّف منتج الشركة غير صالح.');
  }

  const securityRef = pinRef(uid);
  const targetRef = archiveRef(uid, collection, docId);
  const result = await db.runTransaction(async (tx) => {
    const [securitySnap, targetSnap] = await Promise.all([tx.get(securityRef), tx.get(targetRef)]);
    const now = Date.now();
    if (!securitySnap.exists) return { error: 'pin-not-configured' };
    const security = securitySnap.data() || {};
    if (Number(security.lockedUntil) > now) {
      return { error: 'locked', lockedUntil: Number(security.lockedUntil) };
    }
    if (!verifyPin(pin, security)) {
      const attempts = Number(security.attempts || 0) + 1;
      const lockedUntil = attempts >= MAX_PIN_ATTEMPTS ? now + LOCK_MS : 0;
      tx.set(securityRef, { attempts: lockedUntil ? 0 : attempts, lockedUntil, updatedAt: now }, { merge: true });
      return { error: 'invalid-pin', attemptsRemaining: Math.max(0, MAX_PIN_ATTEMPTS - attempts), lockedUntil };
    }
    if (!targetSnap.exists) return { error: 'not-found' };

    const target = targetSnap.data() || {};
    if (action === 'replace' && target.isDeleted === true && String(target.replacedBy || '') !== replacementId) {
      return { error: 'already-archived' };
    }
    if (action === 'replace' && target.status !== 'active') return { error: 'not-active' };
    if (collection === 'dailyCloses' && target.type !== 'expense') {
      return { error: 'not-archivable' };
    }
    if (action === 'archive-company-product') {
      const products = Array.isArray(target.products) ? target.products : [];
      const found = products.some((p, index) => p && String(p.id || stableCompanyProductIdServer(docId, index, p.name)) === productId);
      if (!found) return { error: 'product-not-found' };
      const archivedProductIds = Array.isArray(target.archivedProductIds) ? target.archivedProductIds.map(String) : [];
      if (!archivedProductIds.includes(productId)) archivedProductIds.push(productId);
      tx.set(securityRef, { attempts: 0, lockedUntil: 0, lastVerifiedAt: now, updatedAt: now }, { merge: true });
      tx.update(targetRef, { archivedProductIds, updatedAt: now, _localTs: now, _serverTs: admin.firestore.FieldValue.serverTimestamp() });
      return { ok: true, collection, docId, action, productId, archivedAt: now, relatedReason: null, relatedIds: { returns: [], payments: [] } };
    }

    let relatedReturns = [];
    let relatedPayments = [];
    if (collection === 'invoices') {
      const returnsQuery = db.collection(`users/${uid}/returns`).where('invoiceId', '==', docId).limit(200);
      const paymentsQuery = db.collection(`users/${uid}/payments`).where('invoiceId', '==', docId).limit(200);
      const [returnsSnap, paymentsSnap] = await Promise.all([tx.get(returnsQuery), tx.get(paymentsQuery)]);
      if (returnsSnap.size >= 200 || paymentsSnap.size >= 200) return { error: 'too-many-related' };
      relatedReturns = returnsSnap.docs;
      relatedPayments = paymentsSnap.docs;
    }

    tx.set(securityRef, { attempts: 0, lockedUntil: 0, lastVerifiedAt: now, updatedAt: now }, { merge: true });
    if (action === 'cancel') {
      if (target.status !== 'cancelled') tx.update(targetRef, { status: 'cancelled', cancelledAt: now, _localTs: now, _serverTs: admin.firestore.FieldValue.serverTimestamp() });
    } else if (target.isDeleted !== true) {
      const update = { isDeleted: true, deletedAt: now, deletedReason: action === 'replace' ? 'invoice_edited' : 'pin_authorized_archive', _localTs: now, _serverTs: admin.firestore.FieldValue.serverTimestamp() };
      if (action === 'replace') update.replacedBy = replacementId;
      tx.update(targetRef, update);
    }

    const relatedIds = { returns: [], payments: [] };
    const relatedReason = action === 'replace' ? 'invoice_edited' : (action === 'cancel' ? 'invoice_cancelled' : 'invoice_archived');
    for (const doc of relatedReturns) {
      relatedIds.returns.push(doc.id);
      if (doc.data().isDeleted !== true) tx.update(doc.ref, { isDeleted: true, deletedAt: now, deletedReason: relatedReason, _localTs: now, _serverTs: admin.firestore.FieldValue.serverTimestamp() });
    }
    for (const doc of relatedPayments) {
      relatedIds.payments.push(doc.id);
      if (doc.data().isDeleted !== true) tx.update(doc.ref, { isDeleted: true, deletedAt: now, deletedReason: relatedReason, _localTs: now, _serverTs: admin.firestore.FieldValue.serverTimestamp() });
    }
    return { ok: true, collection, docId, action, archivedAt: now, relatedReason, relatedIds };
  });

  if (result.error === 'pin-not-configured') {
    throw new HttpsError('failed-precondition', 'يجب تعيين رمز PIN جديد من إعدادات المتجر أولاً.');
  }
  if (result.error === 'locked') {
    throw new HttpsError('resource-exhausted', 'تم إيقاف محاولات PIN مؤقتاً. حاول لاحقاً.', result);
  }
  if (result.error === 'invalid-pin') {
    throw new HttpsError('permission-denied', 'رمز PIN غير صحيح.', result);
  }
  if (result.error === 'already-archived') throw new HttpsError('failed-precondition', 'تم تعديل أو أرشفة الفاتورة من جهاز آخر؛ أعد تحميلها قبل المتابعة.');
  if (result.error === 'not-active') throw new HttpsError('failed-precondition', 'الفاتورة لم تعد نشطة؛ أعد تحميلها قبل تعديلها.');
  if (result.error === 'product-not-found') throw new HttpsError('not-found', 'منتج الشركة لم يعد موجوداً.');
  if (result.error === 'not-found') throw new HttpsError('not-found', 'السجل المطلوب غير موجود.');
  if (result.error === 'not-archivable') throw new HttpsError('failed-precondition', 'لا يمكن أرشفة هذا السجل.');
  if (result.error === 'too-many-related') throw new HttpsError('resource-exhausted', 'عدد السجلات المرتبطة كبير؛ لم يتم تنفيذ الأرشفة.');
  return result;
});

exports.restoreFailedInvoiceEdit = onCall({ region: REGION, timeoutSeconds: 45 }, async (request) => {
  const uid = requireUid(request);
  const invoiceId = String(request.data && request.data.invoiceId || '');
  const replacementId = String(request.data && request.data.replacementId || '');
  if (!invoiceId || !replacementId || invoiceId.includes('/') || replacementId.includes('/')) {
    throw new HttpsError('invalid-argument', 'بيانات استعادة الفاتورة غير صالحة.');
  }
  const originalRef = archiveRef(uid, 'invoices', invoiceId);
  const replacementRef = archiveRef(uid, 'invoices', replacementId);
  const returnsQuery = db.collection(`users/${uid}/returns`).where('invoiceId', '==', invoiceId).limit(200);
  const paymentsQuery = db.collection(`users/${uid}/payments`).where('invoiceId', '==', invoiceId).limit(200);
  const result = await db.runTransaction(async (tx) => {
    const [originalSnap, replacementSnap, returnsSnap, paymentsSnap] = await Promise.all([
      tx.get(originalRef), tx.get(replacementRef), tx.get(returnsQuery), tx.get(paymentsQuery)
    ]);
    if (!originalSnap.exists) return { error: 'not-found' };
    if (replacementSnap.exists) return { error: 'replacement-exists' };
    const original = originalSnap.data() || {};
    if (String(original.replacedBy || '') !== replacementId || original.deletedReason !== 'invoice_edited') {
      return { error: 'not-eligible' };
    }
    const now = Date.now();
    tx.update(originalRef, {
      isDeleted: false,
      deletedAt: admin.firestore.FieldValue.delete(),
      deletedReason: admin.firestore.FieldValue.delete(),
      replacedBy: admin.firestore.FieldValue.delete(),
      restoredAt: now,
      _localTs: now,
      _serverTs: admin.firestore.FieldValue.serverTimestamp()
    });
    for (const doc of returnsSnap.docs) {
      if (doc.data().deletedReason === 'invoice_edited') tx.update(doc.ref, {
        isDeleted: false,
        deletedAt: admin.firestore.FieldValue.delete(),
        deletedReason: admin.firestore.FieldValue.delete(),
        restoredAt: now,
        _localTs: now,
        _serverTs: admin.firestore.FieldValue.serverTimestamp()
      });
    }
    for (const doc of paymentsSnap.docs) {
      if (doc.data().deletedReason === 'invoice_edited') tx.update(doc.ref, {
        isDeleted: false,
        deletedAt: admin.firestore.FieldValue.delete(),
        deletedReason: admin.firestore.FieldValue.delete(),
        restoredAt: now,
        _localTs: now,
        _serverTs: admin.firestore.FieldValue.serverTimestamp()
      });
    }
    return { ok: true, restoredAt: now };
  });
  if (result.error === 'not-found') throw new HttpsError('not-found', 'الفاتورة الأصلية غير موجودة.');
  if (result.error === 'replacement-exists') throw new HttpsError('failed-precondition', 'الفاتورة البديلة موجودة على الخادم؛ لم تتم استعادة الأصل.');
  if (result.error === 'not-eligible') throw new HttpsError('failed-precondition', 'لا تنطبق شروط استعادة الفاتورة الأصلية.');
  return result;
});

exports.authorizeCloudWipe = onCall({ region: REGION, timeoutSeconds: 30 }, async (request) => {
  const uid = requireUid(request);
  const pin = cleanPin(request.data && request.data.pin);
  const epoch = Math.max(1, Number(request.data && request.data.epoch) || 1);
  const requestedMode = String(request.data && request.data.mode || 'clear');
  const mode = requestedMode === 'replace' ? 'replace' : 'clear';
  const securityRef = pinRef(uid);
  const settingsRef = db.doc(`users/${uid}/store/settings`);
  const result = await db.runTransaction(async (tx) => {
    const [securitySnap, settingsSnap] = await Promise.all([tx.get(securityRef), tx.get(settingsRef)]);
    const now = Date.now();
    if (!securitySnap.exists) return { error: 'pin-not-configured' };
    const security = securitySnap.data() || {};
    if (Number(security.lockedUntil) > now) return { error: 'locked', lockedUntil: Number(security.lockedUntil) };
    if (!verifyPin(pin, security)) {
      const attempts = Number(security.attempts || 0) + 1;
      const lockedUntil = attempts >= MAX_PIN_ATTEMPTS ? now + LOCK_MS : 0;
      tx.set(securityRef, { attempts: lockedUntil ? 0 : attempts, lockedUntil, updatedAt: now }, { merge: true });
      return { error: 'invalid-pin' };
    }
    tx.set(securityRef, { attempts: 0, lockedUntil: 0, lastVerifiedAt: now, updatedAt: now }, { merge: true });
    tx.set(settingsRef, {
      wipeLock: true,
      wipeAuthorized: true,
      wipeMode: mode,
      cloudEpoch: epoch,
      updatedAt: now
    }, { merge: true });
    return { ok: true };
  });
  if (result.error === 'pin-not-configured') throw new HttpsError('failed-precondition', 'يجب تعيين رمز PIN قبل تصفير السحابة.');
  if (result.error === 'locked') throw new HttpsError('resource-exhausted', 'تم إيقاف محاولات PIN مؤقتاً. حاول لاحقاً.');
  if (result.error === 'invalid-pin') throw new HttpsError('permission-denied', 'رمز PIN غير صحيح.');
  return { ok: true, epoch, mode };
});

function normalizeArabicServer(value) {
  return String(value || '').toLowerCase()
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[أآإٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/[ؤئ]/g, 'ء').replace(/گ/g, 'ك').replace(/پ/g, 'ب')
    .replace(/[\u064b-\u065f\u0670]/g, '').replace(/\s+/g, ' ').trim();
}
function stableCompanyProductIdServer(companyId, index, name) {
  const hash = value => {
    let h = 2166136261;
    for (const ch of String(value || '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  };
  return 'cp_' + hash(companyId) + '_' + Math.max(0, Number(index) || 0) + '_' + hash(normalizeArabicServer(String(name || '').trim()));
}

exports.migrateCompanyProductArchiveMarkers = onCall({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const uid = requireUid(request);
  const pin = cleanPin(request.data && request.data.pin);
  const securityRef = pinRef(uid);
  const verified = await db.runTransaction(async (tx) => {
    const snap = await tx.get(securityRef);
    const now = Date.now();
    if (!snap.exists) return { error: 'pin-not-configured' };
    const security = snap.data() || {};
    if (Number(security.companyProductArchiveMigrationVersion || 0) >= 1) return { done: true };
    if (Number(security.lockedUntil) > now) return { error: 'locked' };
    if (!verifyPin(pin, security)) {
      const attempts = Number(security.attempts || 0) + 1;
      const lockedUntil = attempts >= MAX_PIN_ATTEMPTS ? now + LOCK_MS : 0;
      tx.set(securityRef, { attempts: lockedUntil ? 0 : attempts, lockedUntil, updatedAt: now }, { merge: true });
      return { error: 'invalid-pin' };
    }
    tx.set(securityRef, { attempts: 0, lockedUntil: 0, lastVerifiedAt: now, updatedAt: now }, { merge: true });
    return { ok: true };
  });
  if (verified.error === 'pin-not-configured') throw new HttpsError('failed-precondition', 'يجب تعيين رمز PIN أولاً.');
  if (verified.error === 'locked') throw new HttpsError('resource-exhausted', 'تم إيقاف محاولات PIN مؤقتاً. حاول لاحقاً.');
  if (verified.error === 'invalid-pin') throw new HttpsError('permission-denied', 'رمز PIN غير صحيح.');
  if (verified.done) return { ok: true, alreadyMigrated: true, companiesUpdated: 0 };

  const snap = await db.collection(`users/${uid}/companies`).get();
  let changed = 0;
  let batch = db.batch();
  let writes = 0;
  for (const doc of snap.docs) {
    const data = doc.data() || {};
    const products = Array.isArray(data.products) ? data.products : [];
    const ids = new Set(Array.isArray(data.archivedProductIds) ? data.archivedProductIds.map(String) : []);
    products.forEach((product, index) => {
      if (product && product.isDeleted === true) ids.add(String(product.id || stableCompanyProductIdServer(doc.id, index, product.name)));
    });
    const next = Array.from(ids);
    const current = Array.isArray(data.archivedProductIds) ? data.archivedProductIds.map(String) : [];
    if (JSON.stringify(next) !== JSON.stringify(current)) {
      batch.update(doc.ref, { archivedProductIds: next, updatedAt: Date.now() });
      changed++; writes++;
      if (writes >= 400) { await batch.commit(); batch = db.batch(); writes = 0; }
    }
  }
  if (writes) await batch.commit();
  await securityRef.set({ companyProductArchiveMigrationVersion: 1, updatedAt: Date.now() }, { merge: true });
  return { ok: true, companiesUpdated: changed };
});
