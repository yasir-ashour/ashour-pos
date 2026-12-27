'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} = require('@firebase/rules-unit-testing');
const {
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  writeBatch
} = require('firebase/firestore');

(async () => {
  const rules = fs.readFileSync(path.join(__dirname, '../../firestore.rules'), 'utf8');
  const env = await initializeTestEnvironment({
    projectId: 'demo-ashour-pos',
    firestore: { rules }
  });

  try {
    const db = env.authenticatedContext('owner-1').firestore();
    const invoice = doc(db, 'users/owner-1/invoices/inv-1');

    await assertSucceeds(setDoc(invoice, {
      id: 'inv-1', status: 'active', total: 100, paid: 0, remaining: 100
    }));
    await assertSucceeds(updateDoc(invoice, { paid: 20, remaining: 80 }));
    await assertSucceeds(updateDoc(invoice, { isDeleted: true, deletedAt: Date.now(), deletedReason: 'pin_authorized_archive' }));
    await assertFails(updateDoc(invoice, { isDeleted: false, deletedAt: deleteField(), deletedReason: deleteField() }));
    await assertFails(updateDoc(invoice, { status: 'cancelled' }));
    await assertFails(deleteDoc(invoice));

    // A cancelled invoice must never be reactivated by a direct client update.
    const cancelledInvoice = doc(db, 'users/owner-1/invoices/inv-cancelled');
    await env.withSecurityRulesDisabled(async (adminContext) => {
      await setDoc(doc(adminContext.firestore(), 'users/owner-1/invoices/inv-cancelled'), {
        id: 'inv-cancelled', status: 'cancelled', total: 100, paid: 100, remaining: 0
      });
    });
    await assertFails(updateDoc(cancelledInvoice, { status: 'active' }));
    await assertSucceeds(updateDoc(cancelledInvoice, { notes: 'ملاحظة مسموحة دون تغيير حالة الإلغاء' }));

    // Ordinary archives remain irreversible from the browser.
    const archivedInvoice = doc(db, 'users/owner-1/invoices/inv-archived');
    await env.withSecurityRulesDisabled(async (adminContext) => {
      await setDoc(doc(adminContext.firestore(), 'users/owner-1/invoices/inv-archived'), {
        id: 'inv-archived', status: 'active', total: 50, paid: 0, remaining: 50,
        isDeleted: true, deletedAt: Date.now(), deletedReason: 'pin_authorized_archive'
      });
    });
    await assertFails(updateDoc(archivedInvoice, { isDeleted: false, deletedAt: deleteField(), deletedReason: deleteField() }));
    await assertSucceeds(updateDoc(archivedInvoice, { notes: 'ملاحظة دون إلغاء علامة الأرشفة' }));

    const failedEdit = doc(db, 'users/owner-1/invoices/inv-failed-edit');
    await env.withSecurityRulesDisabled(async (adminContext) => {
      await setDoc(doc(adminContext.firestore(), 'users/owner-1/invoices/inv-failed-edit'), {
        id: 'inv-failed-edit', status: 'active', total: 50, paid: 0, remaining: 50,
        isDeleted: true, deletedAt: Date.now(), deletedReason: 'invoice_edited', replacedBy: 'replacement-missing'
      });
    });
    await assertSucceeds(updateDoc(failedEdit, {
      isDeleted: false, deletedAt: deleteField(), deletedReason: deleteField(), replacedBy: deleteField(),
      restoredAt: Date.now(), updatedAt: Date.now(), _localTs: Date.now()
    }));

    const replacementExists = doc(db, 'users/owner-1/invoices/inv-replacement-exists');
    const blockedRestore = doc(db, 'users/owner-1/invoices/inv-blocked-restore');
    await env.withSecurityRulesDisabled(async (adminContext) => {
      const adb = adminContext.firestore();
      await setDoc(replacementExists, { id: 'inv-replacement-exists', status: 'active' });
      await setDoc(blockedRestore, {
        id: 'inv-blocked-restore', status: 'active', isDeleted: true,
        deletedReason: 'invoice_edited', replacedBy: 'inv-replacement-exists'
      });
    });
    await assertFails(updateDoc(blockedRestore, {
      isDeleted: false, deletedAt: deleteField(), deletedReason: deleteField(), replacedBy: deleteField(),
      restoredAt: Date.now(), updatedAt: Date.now(), _localTs: Date.now()
    }));

    const payment = doc(db, 'users/owner-1/payments/pay-1');
    await assertSucceeds(setDoc(payment, { id: 'pay-1', amount: 20 }));
    await assertSucceeds(setDoc(doc(db, 'users/owner-1/payments/pay-linked'), {
      id: 'pay-linked', amount: 10, invoiceId: 'inv-1'
    }));
    await assertFails(setDoc(doc(db, 'users/owner-1/payments/pay-archived-parent'), {
      id: 'pay-archived-parent', amount: 10, invoiceId: 'inv-archived'
    }));
    await assertSucceeds(updateDoc(payment, {
      isDeleted: true, deletedAt: Date.now(), deletedReason: 'pin_authorized_archive'
    }));
    await assertFails(updateDoc(payment, { isDeleted: false, deletedAt: deleteField(), deletedReason: deleteField() }));

    const linkedReturn = doc(db, 'users/owner-1/returns/ret-linked');
    await assertSucceeds(setDoc(linkedReturn, { id: 'ret-linked', amount: 5, invoiceId: 'inv-1' }));
    await assertFails(setDoc(doc(db, 'users/owner-1/returns/ret-archived-parent'), {
      id: 'ret-archived-parent', amount: 5, invoiceId: 'inv-archived'
    }));

    const restoreInvoice = doc(db, 'users/owner-1/invoices/inv-restore-with-links');
    const restorePayment = doc(db, 'users/owner-1/payments/pay-restore-with-links');
    const restoreReturn = doc(db, 'users/owner-1/returns/ret-restore-with-links');
    await env.withSecurityRulesDisabled(async (adminContext) => {
      const adb = adminContext.firestore();
      await setDoc(doc(adb, 'users/owner-1/invoices/inv-restore-with-links'), {
        id: 'inv-restore-with-links', status: 'active', isDeleted: true, deletedAt: Date.now(),
        deletedReason: 'invoice_edited', replacedBy: 'replacement-not-created'
      });
      await setDoc(doc(adb, 'users/owner-1/payments/pay-restore-with-links'), {
        id: 'pay-restore-with-links', amount: 15, invoiceId: 'inv-restore-with-links',
        isDeleted: true, deletedAt: Date.now(), deletedReason: 'invoice_edited'
      });
      await setDoc(doc(adb, 'users/owner-1/returns/ret-restore-with-links'), {
        id: 'ret-restore-with-links', amount: 5, invoiceId: 'inv-restore-with-links',
        isDeleted: true, deletedAt: Date.now(), deletedReason: 'invoice_edited'
      });
    });
    await assertFails(updateDoc(restorePayment, { isDeleted: false, deletedAt: deleteField(), deletedReason: deleteField() }));
    const restoreBatch = writeBatch(db);
    restoreBatch.update(restoreInvoice, {
      isDeleted: false, deletedAt: deleteField(), deletedReason: deleteField(), replacedBy: deleteField(),
      restoredAt: Date.now(), updatedAt: Date.now(), _localTs: Date.now()
    });
    [restorePayment, restoreReturn].forEach(ref => restoreBatch.update(ref, {
      isDeleted: false, deletedAt: deleteField(), deletedReason: deleteField(),
      restoredAt: Date.now(), updatedAt: Date.now(), _localTs: Date.now()
    }));
    await assertSucceeds(restoreBatch.commit());

    const product = doc(db, 'users/owner-1/products/product-1');
    await assertSucceeds(setDoc(product, { id: 'product-1', name: 'Product' }));
    await assertFails(updateDoc(product, { isDeleted: true }));
    await assertFails(setDoc(doc(db, 'users/owner-1/invoices/pre-archived'), {
      status: 'active', total: 10, paid: 0, remaining: 10, isDeleted: true
    }));

    const settings = doc(db, 'users/owner-1/store/settings');
    await assertSucceeds(setDoc(settings, { wipeLock: false, cloudEpoch: 1 }));
    await assertFails(updateDoc(settings, { wipeLock: true }));
    await assertFails(updateDoc(settings, { wipeAuthorized: true }));
    await assertFails(setDoc(doc(db, 'users/owner-1/security/archivePin'), {
      salt: 'not-readable', hash: 'not-writable'
    }));

    const company = doc(db, 'users/owner-1/companies/company-1');
    await assertSucceeds(setDoc(company, {
      id: 'company-1', name: 'Company', products: [{ id: 'p-1', name: 'Item' }],
      archivedProductIds: []
    }));
    await assertSucceeds(updateDoc(company, { archivedProductIds: ['p-1'] }));
    await assertFails(updateDoc(company, { archivedProductIds: [] }));
    await assertFails(updateDoc(company, { products: [] }));
    await assertSucceeds(updateDoc(company, { products: [{ id: 'p-1', name: 'Renamed' }] }));

    const printJob = doc(db, 'users/owner-1/print_queue/job-1');
    await assertSucceeds(setDoc(printJob, { status: 'pending' }));
    await assertSucceeds(updateDoc(printJob, { status: 'printing' }));
    await assertSucceeds(deleteDoc(printJob));

    await env.withSecurityRulesDisabled(async (adminContext) => {
      await setDoc(doc(adminContext.firestore(), 'users/owner-1/store/settings'), {
        wipeLock: true, wipeAuthorized: true, cloudEpoch: 2
      });
    });
    await assertSucceeds(deleteDoc(invoice));

    const stranger = env.authenticatedContext('stranger-2').firestore();
    await assertFails(setDoc(doc(stranger, 'users/owner-1/invoices/foreign'), {
      status: 'active', total: 10, paid: 0, remaining: 10
    }));

    assert.ok(true, 'Firestore security rule checks passed');
    process.stdout.write('Firestore security rules: all assertions passed.\\n');
  } finally {
    await env.cleanup();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
