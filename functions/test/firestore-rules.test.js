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
  deleteDoc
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
    // Invoice owner updates may still archive an invoice for the legacy invoice-edit flow.
    // The delete UI itself now uses the PIN-protected archiveRecord callable.
    await assertSucceeds(updateDoc(invoice, { isDeleted: true }));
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

    // An archived record can only be restored by the trusted server function.
    const archivedInvoice = doc(db, 'users/owner-1/invoices/inv-archived');
    await env.withSecurityRulesDisabled(async (adminContext) => {
      await setDoc(doc(adminContext.firestore(), 'users/owner-1/invoices/inv-archived'), {
        id: 'inv-archived', status: 'active', total: 50, paid: 0, remaining: 50, isDeleted: true
      });
    });
    await assertFails(updateDoc(archivedInvoice, { isDeleted: false }));
    await assertSucceeds(updateDoc(archivedInvoice, { notes: 'ملاحظة دون إلغاء علامة الأرشفة' }));

    const client = doc(db, 'users/owner-1/clients/client-1');
    await assertSucceeds(setDoc(client, { id: 'client-1', name: 'Client', isDeleted: false }));
    await assertFails(updateDoc(client, { isDeleted: true }));
    await assertFails(deleteDoc(client));

    const payment = doc(db, 'users/owner-1/payments/pay-1');
    await assertSucceeds(setDoc(payment, { id: 'pay-1', amount: 20 }));
    // Linked payment archival remains allowed for the legacy invoice-edit flow; restoration is blocked.
    await assertSucceeds(updateDoc(payment, { isDeleted: true }));
    await assertFails(updateDoc(payment, { isDeleted: false }));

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
    await assertFails(updateDoc(company, { archivedProductIds: ['p-1'] }));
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
