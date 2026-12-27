'use strict';

const crypto = require('crypto');
const admin = require('firebase-admin');
const functions = require('firebase-functions');

admin.initializeApp();
const db = admin.firestore();
const FieldValue = admin.firestore.FieldValue;
const REGION = 'us-central1';
const PIN_LENGTH = 4;
const MAX_ARCHIVE_DOCS = 400;

function fail(code, message) {
  throw new functions.https.HttpsError(code, message);
}

function validPin(pin) {
  return typeof pin === 'string' && /^\\d{4}$/.test(pin);
}

function makePinHash(pin, salt) {
  return crypto.scryptSync(pin, salt, 64).toString('hex');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

function legacyPinMatches(pin, salt, expected) {
  if (!validPin(pin) || typeof expected !== 'string' || !expected) return false;
  const source = String(salt || '') + pin;
  const sha = crypto.createHash('sha256').update(source, 'utf8').digest('hex');
  if (sha === expected) return true;
  let h = 5381;
  for (let i = 0; i < source.length; i++) h = ((h << 5) + h + source.charCodeAt(i)) | 0;
  return ('f' + (h >>> 0).toString(16)) === expected;
}

function requireAuth(context) {
  if (!context.auth || !context.auth.uid) fail('unauthenticated', 'يجب تسجيل الدخول أولاً.');
  return context.auth.uid;
}

function refsFor(uid) {
  const user = db.collection('users').doc(uid);
  return {
    user,
    security: user.collection('security').doc('archivePin'),
    legacySettings: user.collection('store').doc('settings')
  };
}

async function checkStoredPin(uid, pin) {
  if (!validPin(pin)) fail('invalid-argument', 'أدخل رمز الأرشفة المكوّن من أربعة أرقام.');
  const { security } = refsFor(uid);
  const outcome = await db.runTransaction(async tx => {
    const snap = await tx.get(security);
    if (!snap.exists || !snap.get('hash') || !snap.get('salt')) return { configured: false };
    const data = snap.data();
    const now = Date.now();
    const lockUntil = Number(data.lockUntil) || 0;
    if (lockUntil > now) return { locked: true, seconds: Math.ceil((lockUntil - now) / 1000) };
    const matches = safeEqual(makePinHash(pin, String(data.salt)), String(data.hash));
    if (!matches) {
      const attempts = (Number(data.attempts) || 0) + 1;
      const nextLock = attempts >= 5 ? now + 5 * 60 * 1000 : 0;
      tx.set(security, { attempts: nextLock ? 0 : attempts, lockUntil: nextLock, lastFailedAt: now }, { merge: true });
      return { valid: false, locked: !!nextLock, seconds: nextLock ? 300 : 0 };
    }
    tx.set(security, { attempts: 0, lockUntil: 0, lastVerifiedAt: now }, { merge: true });
    return { valid: true };
  });
  if (!outcome.configured) fail('failed-precondition', 'لم يتم إعداد رمز الأرشفة بعد. افتح إعدادات المتجر وغيّر رمز PIN أولاً.');
  if (outcome.locked) fail('resource-exhausted', 'تم إيقاف المحاولات مؤقتاً. حاول بعد ' + outcome.seconds + ' ثانية.');
  if (!outcome.valid) fail('permission-denied', 'رمز الأرشفة غير صحيح.');
}

async function verifyLegacySetupPin(uid, pin, legacyHash, legacySalt) {
  if (!legacyHash) return;
  if (!validPin(pin)) fail('invalid-argument', 'أدخل رمز PIN الحالي المكوّن من أربعة أرقام.');
  const { security } = refsFor(uid);
  const outcome = await db.runTransaction(async tx => {
    const snap = await tx.get(security);
    const data = snap.exists ? snap.data() : {};
    const now = Date.now();
    const lockUntil = Number(data.lockUntil) || 0;
    if (lockUntil > now) return { locked: true, seconds: Math.ceil((lockUntil - now) / 1000) };
    if (!legacyPinMatches(pin, legacySalt, legacyHash)) {
      const attempts = (Number(data.attempts) || 0) + 1;
      const nextLock = attempts >= 5 ? now + 5 * 60 * 1000 : 0;
      tx.set(security, { attempts: nextLock ? 0 : attempts, lockUntil: nextLock, lastFailedAt: now }, { merge: true });
      return { valid: false, locked: !!nextLock, seconds: nextLock ? 300 : 0 };
    }
    tx.set(security, { attempts: 0, lockUntil: 0, lastVerifiedAt: now }, { merge: true });
    return { valid: true };
  });
  if (outcome.locked) fail('resource-exhausted', 'تم إيقاف المحاولات مؤقتاً. حاول بعد ' + outcome.seconds + ' ثانية.');
  if (!outcome.valid) fail('permission-denied', 'رمز PIN الحالي غير صحيح.');
}

exports.setArchivePin = functions.region(REGION).https.onCall(async (data, context) => {
  const uid = requireAuth(context);
  const newPin = data && data.newPin;
  const currentPin = data && data.currentPin;
  if (!validPin(newPin) || newPin === '1234') fail('invalid-argument', 'اختر رمز أرشفة جديداً من أربعة أرقام، ولا تستخدم الرمز الافتراضي 1234.');
  const { security, legacySettings } = refsFor(uid);
  const current = await security.get();

  if (current.exists && current.get('hash') && current.get('salt')) {
    await checkStoredPin(uid, String(currentPin || ''));
  } else {
    const legacy = await legacySettings.get();
    const legacyHash = legacy.exists ? String(legacy.get('pinHash') || '') : '';
    const legacySalt = legacy.exists ? String(legacy.get('pinSalt') || '') : '';
    if (legacyHash) {
      await verifyLegacySetupPin(uid, String(currentPin || ''), legacyHash, legacySalt);
    }
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = makePinHash(newPin, salt);
  await security.set({
    hash,
    salt,
    algorithm: 'scrypt-64',
    attempts: 0,
    lockUntil: 0,
    updatedAt: Date.now(),
    updatedBy: uid
  }, { merge: true });
  return { ok: true, message: 'تم تحديث رمز الأرشفة على الخادم.' };
});

const ALLOWED_COLLECTIONS = new Set([
  'invoices', 'payments', 'returns', 'companyPayments', 'purchases',
  'personDebts', 'products', 'orders', 'heldInvoices', 'dailyCloses',
  'directSales', 'noInvoiceItems', 'refunds'
]);

exports.archiveRecord = functions.region(REGION).https.onCall(async (data, context) => {
  const uid = requireAuth(context);
  const collection = String((data && data.collection) || '');
  const operation = String((data && data.operation) || 'archive');
  const singleId = data && data.id != null ? String(data.id) : '';
  const ids = Array.isArray(data && data.ids) ? [...new Set(data.ids.map(String))] : (singleId ? [singleId] : []);
  const reason = String((data && data.reason) || 'archived').slice(0, 80);

  if (!ALLOWED_COLLECTIONS.has(collection)) fail('invalid-argument', 'مجموعة السجلات غير مسموح بأرشفتها بهذه الطريقة.');
  if (!ids.length || ids.length > 100 || ids.some(id => !id || id.length > 180 || id.includes('/'))) {
    fail('invalid-argument', 'معرّف السجل غير صالح.');
  }
  if (collection === 'invoices' && (ids.length !== 1 || !['archive', 'cancel'].includes(operation))) {
    fail('invalid-argument', 'يجب معالجة فاتورة واحدة في كل طلب.');
  }
  if (collection !== 'invoices' && operation !== 'archive') fail('invalid-argument', 'نوع العملية غير مدعوم.');

  await checkStoredPin(uid, String((data && data.pin) || ''));
  const now = Date.now();
  const userRef = db.collection('users').doc(uid);
  const changed = await db.runTransaction(async tx => {
    const refs = ids.map(id => userRef.collection(collection).doc(id));
    const snaps = await Promise.all(refs.map(ref => tx.get(ref)));
    const docs = snaps.map((snap, i) => ({ snap, ref: refs[i] }));
    if (docs.some(x => !x.snap.exists)) fail('not-found', 'بعض السجلات لم تعد موجودة. حدّث البيانات ثم حاول مجدداً.');
    if (docs.some(x => x.snap.get('isDeleted') === true)) fail('failed-precondition', 'هذا السجل مؤرشف بالفعل.');
    if (collection === 'invoices' && docs.some(x => x.snap.get('status') === 'cancelled')) fail('failed-precondition', 'هذه الفاتورة ملغاة بالفعل.');
    if (collection === 'dailyCloses' && docs.some(x => x.snap.get('type') !== 'expense')) {
      fail('failed-precondition', 'يمكن أرشفة المصروفات فقط من سجل الصندوق.');
    }

    // اجمع كل القراءات المرتبطة قبل تنفيذ أي كتابة داخل المعاملة.
    let related = [];
    if (collection === 'invoices') {
      const invoiceId = ids[0];
      const [returnsSnap, paymentsSnap] = await Promise.all([
        tx.get(userRef.collection('returns').where('invoiceId', '==', invoiceId)),
        tx.get(userRef.collection('payments').where('invoiceId', '==', invoiceId))
      ]);
      returnsSnap.forEach(doc => { if (!doc.get('isDeleted')) related.push({ ref: doc.ref, collection: 'returns' }); });
      paymentsSnap.forEach(doc => {
        if (doc.get('isDeleted')) return;
        const method = String(doc.get('method') || '');
        const notes = String(doc.get('notes') || '');
        if (method.includes('فائض فاتورة') || notes.includes('فائض الفاتورة')) {
          related.push({ ref: doc.ref, collection: 'payments' });
        }
      });
    }
    if (docs.length + related.length > MAX_ARCHIVE_DOCS) {
      fail('resource-exhausted', 'عدد السجلات المرتبطة كبير جداً. يرجى تقسيم العملية بعد مراجعة البيانات.');
    }

    const updates = [];
    for (const item of docs) {
      const patch = {
        isDeleted: true,
        deletedAt: now,
        deletedReason: reason,
        updatedAt: now,
        _localTs: now,
        _serverTs: FieldValue.serverTimestamp()
      };
      if (collection === 'invoices' && operation === 'cancel') {
        patch.isDeleted = false;
        delete patch.deletedAt;
        delete patch.deletedReason;
        patch.status = 'cancelled';
        patch.cancelledAt = new Date(now).toISOString();
      }
      tx.update(item.ref, patch);
      updates.push({ collection, id: item.ref.id, patch: { ...patch, _serverTs: now } });
    }
    for (const item of related) {
      const patch = {
        isDeleted: true,
        deletedAt: now,
        deletedReason: 'invoice_' + (operation === 'cancel' ? 'cancelled' : 'archived'),
        updatedAt: now,
        _localTs: now,
        _serverTs: FieldValue.serverTimestamp()
      };
      tx.update(item.ref, patch);
      updates.push({ collection: item.collection, id: item.ref.id, patch: { ...patch, _serverTs: now } });
    }
    return updates;
  });

  return { ok: true, changed, processedAt: now };
});
