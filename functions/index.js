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

exports.beginMaintenance = functions.region(REGION).https.onCall(async (data, context) => {
  const uid = requireAuth(context);
  await checkStoredPin(uid, String((data && data.pin) || ''));
  const mode = ['replace', 'clear'].includes(String(data && data.mode)) ? String(data.mode) : 'replace';
  const now = Date.now();
  const { security } = refsFor(uid);
  await security.set({
    maintenanceLock: true,
    maintenanceMode: mode,
    maintenanceStartedAt: now,
    maintenanceExpiresAt: admin.firestore.Timestamp.fromMillis(now + 30 * 60 * 1000)
  }, { merge: true });
  return { ok: true, expiresAt: now + 30 * 60 * 1000 };
});

exports.endMaintenance = functions.region(REGION).https.onCall(async (data, context) => {
  const uid = requireAuth(context);
  const { security } = refsFor(uid);
  const snap = await security.get();
  if (data && data.resetArchivePin === true) {
    if (!snap.exists || snap.get('maintenanceLock') !== true || snap.get('maintenanceMode') !== 'clear') {
      fail('failed-precondition', 'لا يمكن إعادة تعيين رمز الأرشفة خارج عملية التصفير المعتمدة.');
    }
    await security.set({
      hash: FieldValue.delete(),
      salt: FieldValue.delete(),
      algorithm: FieldValue.delete(),
      attempts: 0,
      lockUntil: 0,
      pinResetAt: Date.now()
    }, { merge: true });
  }
  await security.set({
    maintenanceLock: false,
    maintenanceMode: null,
    maintenanceEndedAt: Date.now(),
    maintenanceExpiresAt: admin.firestore.Timestamp.fromMillis(0)
  }, { merge: true });
  return { ok: true };
});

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

function normalizeCompanyProductName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[أآإٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ؤئ]/g, 'ء')
    .replace(/گ/g, 'ك')
    .replace(/پ/g, 'ب')
    .replace(/[\u064b-\u065f\u0670]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function stableCompanyProductId(companyId, index, name) {
  const hash = value => {
    let h = 2166136261;
    for (const ch of String(value || '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  };
  return 'cp_' + hash(companyId) + '_' + Math.max(0, Number(index) || 0) + '_' + hash(normalizeCompanyProductName(String(name || '').trim()));
}

exports.saveCompanyProducts = functions.region(REGION).https.onCall(async (data, context) => {
  const uid = requireAuth(context);
  const companyId = String((data && data.companyId) || '');
  const incoming = data && data.products;
  const archiveIds = Array.isArray(data && data.archiveProductIds)
    ? [...new Set(data.archiveProductIds.map(String))]
    : [];
  if (!companyId || companyId.includes('/') || companyId.length > 180) fail('invalid-argument', 'معرّف الشركة غير صالح.');
  if (!Array.isArray(incoming) || incoming.length > 500) fail('invalid-argument', 'قائمة منتجات الشركة غير صالحة.');
  if (archiveIds.length > 50 || archiveIds.some(id => !id || id.length > 180 || id.includes('/'))) {
    fail('invalid-argument', 'معرّفات المنتجات المطلوب أرشفتها غير صالحة.');
  }
  if (archiveIds.length) await checkStoredPin(uid, String((data && data.pin) || ''));

  const companyRef = db.collection('users').doc(uid).collection('companies').doc(companyId);
  const now = Date.now();
  const result = await db.runTransaction(async tx => {
    const snap = await tx.get(companyRef);
    if (!snap.exists) fail('not-found', 'الشركة غير موجودة على الخادم.');
    const currentRaw = Array.isArray(snap.get('products')) ? snap.get('products') : [];
    const current = currentRaw.map((p, index) => p && typeof p === 'object' ? { ...p, id: p.id == null ? stableCompanyProductId(companyId, index, p.name) : String(p.id) } : p);
    const currentById = new Map(current.filter(p => p && p.id != null).map(p => [String(p.id), p]));
    const incomingIds = new Set();
    const incomingById = new Map();
    for (const item of incoming) {
      if (!item || typeof item !== 'object' || item.id == null) fail('invalid-argument', 'يوجد منتج شركة بلا معرّف ثابت.');
      const id = String(item.id);
      if (!id || id.includes('/') || incomingIds.has(id)) fail('invalid-argument', 'معرّف منتج الشركة مكرر أو غير صالح.');
      incomingIds.add(id);
      incomingById.set(id, item);
    }

    for (const id of archiveIds) {
      const old = currentById.get(id);
      if (!old) fail('not-found', 'منتج الشركة المطلوب أرشفته غير موجود.');
      if (old.isDeleted === true) fail('failed-precondition', 'منتج الشركة مؤرشف بالفعل.');
    }

    // دمج حسب معرف المنتج والطابع الزمني: لا يؤدي جهاز يحمل نسخة قديمة
    // إلى حذف منتج أضافه جهاز آخر أو الكتابة فوق تعديل أحدث.
    const finalProducts = [];
    for (const old of current) {
      if (!old || old.id == null) continue;
      const id = String(old.id);
      const submitted = incomingById.get(id);
      if (!submitted) {
        finalProducts.push(old);
        continue;
      }
      const oldDeleted = old.isDeleted === true;
      const wantsDeleted = submitted.isDeleted === true;
      if (oldDeleted && !wantsDeleted) fail('failed-precondition', 'استعادة منتج الشركة تحتاج عملية استعادة مستقلة.');
      if (!oldDeleted && (wantsDeleted || submitted.deletedAt != null || submitted.deletedReason != null) && !archiveIds.includes(id)) {
        fail('permission-denied', 'أرشفة منتجات الشركة تتطلب رمز PIN معتمداً.');
      }

      const incomingTs = Math.max(Number(submitted.updatedAt) || 0, Number(submitted._localTs) || 0);
      const currentTs = Math.max(Number(old.updatedAt) || 0, Number(old._localTs) || 0, Number(old.deletedAt) || 0);
      const clean = incomingTs >= currentTs ? { ...old, ...submitted, id } : { ...old, id };
      delete clean._isDirty;
      delete clean._mirroredAt;
      delete clean._cloudFail;

      if (archiveIds.includes(id)) {
        clean.isDeleted = true;
        clean.deletedAt = now;
        clean.deletedReason = 'company_product_archived';
        clean.updatedAt = now;
        clean._localTs = now;
      } else if (oldDeleted) {
        clean.isDeleted = true;
        clean.deletedAt = old.deletedAt;
        if (old.deletedReason != null) clean.deletedReason = old.deletedReason;
      } else {
        delete clean.isDeleted;
        delete clean.deletedAt;
        delete clean.deletedReason;
      }
      finalProducts.push(clean);
    }

    for (const item of incoming) {
      const id = String(item.id);
      if (currentById.has(id)) continue;
      const clean = { ...item, id };
      if (clean.isDeleted === true || clean.deletedAt != null || clean.deletedReason != null || archiveIds.includes(id)) {
        fail('permission-denied', 'لا يمكن إنشاء منتج شركة مؤرشف مباشرة.');
      }
      delete clean._isDirty;
      delete clean._mirroredAt;
      delete clean._cloudFail;
      finalProducts.push(clean);
    }
    tx.update(companyRef, {
      products: finalProducts,
      updatedAt: now,
      _localTs: now,
      _serverTs: FieldValue.serverTimestamp()
    });
    return { products: finalProducts, updatedAt: now };
  });

  return { ok: true, ...result };
});

const ALLOWED_COLLECTIONS = new Set([
  'invoices', 'payments', 'returns', 'companyPayments', 'purchases',
  'personDebts', 'products', 'orders', 'heldInvoices', 'dailyCloses',
  'directSales', 'noInvoiceItems', 'refunds'
]);

exports.replaceInvoice = functions.region(REGION).https.onCall(async (data, context) => {
  const uid = requireAuth(context);
  const oldInvoiceId = String((data && data.oldInvoiceId) || '');
  const invoice = data && data.invoice;
  const excessPayment = data && data.excessPayment ? data.excessPayment : null;
  if (!oldInvoiceId || oldInvoiceId.includes('/') || oldInvoiceId.length > 180) fail('invalid-argument', 'معرّف الفاتورة الأصلية غير صالح.');
  if (!invoice || typeof invoice !== 'object' || invoice.id == null) fail('invalid-argument', 'بيانات الفاتورة الجديدة غير صالحة.');
  const newInvoiceId = String(invoice.id);
  if (!newInvoiceId || newInvoiceId === oldInvoiceId || newInvoiceId.includes('/') || newInvoiceId.length > 180) {
    fail('invalid-argument', 'معرّف الفاتورة الجديدة غير صالح.');
  }
  const total = Number(invoice.total), paid = Number(invoice.paid), remaining = Number(invoice.remaining);
  if (![total, paid, remaining].every(Number.isFinite) || total < 0 || paid < 0 || remaining < 0 || paid > total + 0.01 || Math.abs(total - paid - remaining) > 0.05) {
    fail('invalid-argument', 'قيم إجمالي الفاتورة والمدفوع والمتبقي غير متطابقة.');
  }
  if (!Array.isArray(invoice.items) || invoice.items.length > 500 || !invoice.clientId || invoice.status !== 'active' || invoice.isDeleted === true || invoice.deletedAt != null) {
    fail('invalid-argument', 'تفاصيل الفاتورة الجديدة غير مكتملة.');
  }
  if (excessPayment) {
    if (!excessPayment.id || String(excessPayment.invoiceId) !== newInvoiceId ||
        String(excessPayment.clientId) !== String(invoice.clientId) ||
        !Number.isFinite(Number(excessPayment.amount)) || Number(excessPayment.amount) <= 0 || excessPayment.isDeleted === true || excessPayment.deletedAt != null) {
      fail('invalid-argument', 'دفعة فائض الفاتورة غير صالحة.');
    }
  }

  await checkStoredPin(uid, String((data && data.pin) || ''));
  const userRef = db.collection('users').doc(uid);
  const oldRef = userRef.collection('invoices').doc(oldInvoiceId);
  const newRef = userRef.collection('invoices').doc(newInvoiceId);
  const excessRef = excessPayment ? userRef.collection('payments').doc(String(excessPayment.id)) : null;
  const now = Date.now();

  const changed = await db.runTransaction(async tx => {
    const [oldSnap, newSnap, excessSnap] = await Promise.all([
      tx.get(oldRef),
      tx.get(newRef),
      excessRef ? tx.get(excessRef) : Promise.resolve(null)
    ]);
    if (!oldSnap.exists || oldSnap.get('isDeleted') === true || oldSnap.get('status') !== 'active') {
      fail('failed-precondition', 'الفاتورة الأصلية لم تعد نشطة. حدّث البيانات قبل التعديل.');
    }
    if (newSnap.exists) fail('already-exists', 'رقم الفاتورة الجديدة مستخدم بالفعل.');
    if (excessSnap && excessSnap.exists) fail('already-exists', 'معرّف دفعة الفائض مستخدم بالفعل.');

    const [returnsSnap, paymentsSnap] = await Promise.all([
      tx.get(userRef.collection('returns').where('invoiceId', '==', oldInvoiceId)),
      tx.get(userRef.collection('payments').where('invoiceId', '==', oldInvoiceId))
    ]);
    const related = [];
    returnsSnap.forEach(doc => { if (!doc.get('isDeleted')) related.push({ ref: doc.ref, collection: 'returns' }); });
    paymentsSnap.forEach(doc => {
      if (doc.get('isDeleted')) return;
      const method = String(doc.get('method') || '');
      const notes = String(doc.get('notes') || '');
      if (method.includes('فائض فاتورة') || notes.includes('فائض الفاتورة')) {
        related.push({ ref: doc.ref, collection: 'payments' });
      }
    });
    if (related.length > MAX_ARCHIVE_DOCS - 2) fail('resource-exhausted', 'عدد السجلات المرتبطة كبير جداً ولا يمكن تعديل الفاتورة بأمان.');

    const updates = [];
    const oldPatch = {
      isDeleted: true,
      deletedAt: now,
      deletedReason: 'invoice_edited',
      replacedBy: newInvoiceId,
      updatedAt: now,
      _localTs: now,
      _serverTs: FieldValue.serverTimestamp()
    };
    tx.update(oldRef, oldPatch);
    updates.push({ collection: 'invoices', id: oldInvoiceId, patch: { ...oldPatch, _serverTs: now } });

    for (const item of related) {
      const patch = {
        isDeleted: true,
        deletedAt: now,
        deletedReason: 'invoice_edited',
        updatedAt: now,
        _localTs: now,
        _serverTs: FieldValue.serverTimestamp()
      };
      tx.update(item.ref, patch);
      updates.push({ collection: item.collection, id: item.ref.id, patch: { ...patch, _serverTs: now } });
    }

    const cleanInvoice = { ...invoice, id: newInvoiceId, updatedAt: now, _localTs: now, _serverTs: FieldValue.serverTimestamp() };
    delete cleanInvoice._isDirty;
    delete cleanInvoice._mirroredAt;
    delete cleanInvoice._cloudFail;
    tx.create(newRef, cleanInvoice);
    updates.push({ collection: 'invoices', id: newInvoiceId, patch: { ...cleanInvoice, _serverTs: now } });

    if (excessPayment) {
      const cleanPayment = { ...excessPayment, id: String(excessPayment.id), updatedAt: now, _localTs: now, _serverTs: FieldValue.serverTimestamp() };
      delete cleanPayment._isDirty;
      delete cleanPayment._mirroredAt;
      delete cleanPayment._cloudFail;
      tx.create(excessRef, cleanPayment);
      updates.push({ collection: 'payments', id: String(excessPayment.id), patch: { ...cleanPayment, _serverTs: now } });
    }
    return updates;
  });

  return { ok: true, changed, processedAt: now };
});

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
