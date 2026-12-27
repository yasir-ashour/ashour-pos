'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const app = fs.readFileSync(path.join(__dirname, '../../app.js'), 'utf8');

function section(startMarker, endMarker, includeEnd = true) {
  const start = app.indexOf(startMarker);
  const end = app.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'Unable to locate production source section: ' + startMarker);
  return app.slice(start, includeEnd ? end + endMarker.length : end);
}

const balanceSource = section(
  'function getClientRawBalance(clientId) {',
  'function getClientCustomPrice(client, productId)',
  false
);
const allocationSource = section(
  'function invOutstanding(inv) {',
  'window.recalculateClientAllocations = recalculateClientAllocations;'
);
const shiftSource = section(
  'function shiftAllocations(allocs, sign) {',
  'async function recordDebtPayment()',
  false
);
const localOnlySource = section(
  'function recalculateClientAllocationsLocalOnly(clientId) {',
  'window.recalculateAllClientAllocationsLocal =',
  false
);
const reconciliationSource = section(
  'function computeWeeklyReconciliation() {',
  'window.computeWeeklyReconciliation = computeWeeklyReconciliation;'
);
const agingSource = section(
  'function computeDebtAging() {',
  'function renderDebtAgingReport()',
  false
);

function createHarness(state) {
  const context = {
    state,
    window: {},
    Date,
    JSON,
    Math,
    roundMoney(value) {
      const n = Number(value) || 0;
      return Math.round((n + Number.EPSILON) * 100) / 100;
    },
    toNum(value) {
      const n = Number(value);
      return Number.isFinite(n) ? n : 0;
    },
    sumList(list, fn) {
      return (list || []).reduce((sum, item) => sum + (Number(fn(item)) || 0), 0);
    }
  };
  vm.createContext(context);
  vm.runInContext(
    balanceSource + '\n' + allocationSource + '\n' + shiftSource + '\n' + localOnlySource + '\n' + reconciliationSource + '\n' + agingSource,
    context,
    { filename: 'app-finance-production-extract.js' }
  );
  return context;
}

function fixture(overrides = {}) {
  return Object.assign({
    clients: [{ id: 'c2', openingDebt: 0 }],
    invoices: [],
    directSales: [],
    payments: [],
    returns: []
  }, overrides);
}

test('overpayments and advance payments preserve customer credit balances', () => {
  const h = createHarness(fixture());
  assert.equal(h.getClientBalanceAfterPayment(25, 60), -35);
  assert.equal(h.getClientBalanceAfterPayment(0, 20), -20);
  assert.equal(h.getClientBalanceAfterPayment(-10, 15), -25);
  assert.equal(h.getClientBalanceAfterPayment(100, 40), 60);
});

test('FIFO allocation pays older direct sales before newer invoices', () => {
  const state = fixture({
    directSales: [{ id: 'sale-old', clientId: 'c2', ts: 10, remaining: 40 }],
    invoices: [{ id: 'invoice-new', clientId: 'c2', status: 'active', ts: 20, remaining: 100 }]
  });
  const h = createHarness(state);
  const allocations = h.allocatePaymentToInvoices('c2', 70);

  assert.equal(state.directSales[0].settled, 40);
  assert.equal(state.invoices[0].settled, 30);
  assert.deepEqual(JSON.parse(JSON.stringify(allocations)), [
    { directSaleId: 'sale-old', type: 'directSale', amount: 40, source: 'payment' },
    { invoiceId: 'invoice-new', amount: 30, source: 'payment' }
  ]);
});

test('cash customer c1 remains excluded from receivable allocation', () => {
  const state = fixture({
    clients: [{ id: 'c1', openingDebt: 25 }],
    invoices: [{ id: 'cash-invoice', clientId: 'c1', status: 'active', remaining: 50 }]
  });
  const h = createHarness(state);
  const allocations = h.allocatePaymentToInvoices('c1', 40);
  h.recalculateClientAllocations('c1');

  assert.deepEqual(JSON.parse(JSON.stringify(allocations)), []);
  assert.equal(state.clients[0].openingDebtSettled || 0, 0);
  assert.equal(state.invoices[0].settled || 0, 0);
});

test('FIFO settles opening debt before older dated receivables', () => {
  const state = fixture({
    clients: [{ id: 'c2', openingDebt: 50 }],
    directSales: [{ id: 'sale-1', clientId: 'c2', ts: 10, remaining: 40 }],
    invoices: [{ id: 'invoice-1', clientId: 'c2', status: 'active', ts: 20, remaining: 100 }]
  });
  const h = createHarness(state);
  const allocations = h.allocatePaymentToInvoices('c2', 60);

  assert.equal(state.clients[0].openingDebtSettled, 50);
  assert.equal(state.clients[0].openingDebtPaymentSettled, 50);
  assert.equal(state.directSales[0].settled, 10);
  assert.deepEqual(JSON.parse(JSON.stringify(allocations)), [
    { clientId: 'c2', openingDebt: true, amount: 50, source: 'payment' },
    { directSaleId: 'sale-1', type: 'directSale', amount: 10, source: 'payment' }
  ]);
});

test('rollback restores opening-debt allocation without changing the original opening balance', () => {
  const state = fixture({ clients: [{ id: 'c2', openingDebt: 30 }] });
  const h = createHarness(state);
  const allocations = h.allocatePaymentToInvoices('c2', 20);
  assert.equal(state.clients[0].openingDebtSettled, 20);

  h.shiftAllocations(allocations, -1);
  assert.equal(state.clients[0].openingDebtSettled, 0);
  assert.equal(state.clients[0].openingDebt, 30);
});

test('unlinked returns settle the oldest opening balance and are tracked separately', () => {
  const state = fixture({
    clients: [{ id: 'c2', openingDebt: 40 }],
    invoices: [{ id: 'invoice-1', clientId: 'c2', status: 'active', ts: 10, remaining: 50 }],
    returns: [{ id: 'return-1', clientId: 'c2', ts: 20, refundType: 'credit', amount: 30 }]
  });
  const h = createHarness(state);
  h.recalculateClientAllocations('c2');

  assert.equal(state.clients[0].openingDebtSettled, 30);
  assert.equal(state.clients[0].openingDebtReturnSettled, 30);
  assert.equal(state.clients[0].openingDebtPaymentSettled || 0, 0);
  assert.equal(state.invoices[0].settled || 0, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(state.returns[0].allocations)), [
    { clientId: 'c2', openingDebt: true, amount: 30, source: 'return' }
  ]);

  const report = h.computeWeeklyReconciliation();
  assert.equal(report.diff, 0);
  assert.equal(report.allocationMismatchCount, 0);
  assert.equal(report.balanced, true);
});

test('recalculation rebuilds invoice and direct-sale allocations deterministically', () => {
  const state = fixture({
    directSales: [{ id: 'sale-1', clientId: 'c2', ts: 10, remaining: 30, settled: 12 }],
    invoices: [{ id: 'invoice-1', clientId: 'c2', status: 'active', ts: 20, remaining: 100, settled: 8 }],
    payments: [{ id: 'pay-1', clientId: 'c2', ts: 30, amount: 80 }]
  });
  const h = createHarness(state);
  h.recalculateClientAllocations('c2');

  assert.equal(state.directSales[0].settled, 30);
  assert.equal(state.invoices[0].settled, 50);
  assert.deepEqual(JSON.parse(JSON.stringify(state.payments[0].allocations)), [
    { directSaleId: 'sale-1', type: 'directSale', amount: 30, source: 'payment' },
    { invoiceId: 'invoice-1', amount: 50, source: 'payment' }
  ]);
});


test('unlinked returns reduce the oldest receivable without being counted as cash paid', () => {
  const state = fixture({
    directSales: [{ id: 'sale-1', clientId: 'c2', ts: 10, remaining: 30 }],
    invoices: [{ id: 'invoice-1', clientId: 'c2', status: 'active', ts: 20, remaining: 100 }],
    returns: [{ id: 'return-1', clientId: 'c2', ts: 30, refundType: 'credit', amount: 45 }]
  });
  const h = createHarness(state);
  h.recalculateClientAllocations('c2');

  assert.equal(state.directSales[0].settled, 30);
  assert.equal(state.directSales[0].returnSettled, 30);
  assert.equal(state.directSales[0].paymentSettled || 0, 0);
  assert.equal(state.invoices[0].settled, 15);
  assert.equal(state.invoices[0].returnSettled, 15);
  assert.equal(h.directSalePaidTotal(state.directSales[0]), 0);
  assert.equal(h.invoicePaidTotal(state.invoices[0]), 0);
  assert.deepEqual(JSON.parse(JSON.stringify(state.returns[0].allocations)), [
    { directSaleId: 'sale-1', type: 'directSale', amount: 30, source: 'return' },
    { invoiceId: 'invoice-1', amount: 15, source: 'return' }
  ]);
});

test('allocation rollback restores a direct-sale settlement', () => {
  const state = fixture({
    directSales: [{ id: 'sale-1', clientId: 'c2', ts: 1, remaining: 75, settled: 0 }]
  });
  const h = createHarness(state);
  const allocations = h.allocatePaymentToInvoices('c2', 25);
  assert.equal(state.directSales[0].settled, 25);

  h.shiftAllocations(allocations, -1);
  assert.equal(state.directSales[0].settled, 0);
  assert.equal(state.directSales[0].debtClosed, false);
});

test('debt aging includes opening debt, direct sales, and invoices in chronological order', () => {
  const now = Date.now();
  const day = 86400000;
  const state = fixture({
    clients: [{
      id: 'c2',
      openingDebt: 100,
      openingDebtTs: now - 120 * day,
      openingDebtSettled: 20,
      openingDebtPaymentSettled: 20,
      openingDebtReturnSettled: 0
    }],
    directSales: [{ id: 'sale-1', clientId: 'c2', ts: now - 70 * day, remaining: 40 }],
    invoices: [{ id: 'invoice-1', clientId: 'c2', status: 'active', ts: now - 10 * day, remaining: 60 }],
    payments: [{ id: 'pay-1', clientId: 'c2', amount: 20, allocations: [{ clientId: 'c2', openingDebt: true, amount: 20 }] }]
  });
  const report = createHarness(state).computeDebtAging();
  assert.equal(report.total, 180);
  assert.equal(report.d90p, 80);
  assert.equal(report.d90, 40);
  assert.equal(report.d30, 60);
  assert.equal(report.unclassified, 0);
});

test('debt aging keeps receivables without dates unclassified', () => {
  const now = Date.now();
  const state = fixture({
    clients: [{ id: 'c2', openingDebt: 30 }],
    directSales: [{ id: 'sale-no-date', clientId: 'c2', remaining: 20 }],
    invoices: [{ id: 'invoice-dated', clientId: 'c2', status: 'active', ts: now - 5 * 86400000, remaining: 50 }]
  });
  const report = createHarness(state).computeDebtAging();
  assert.equal(report.total, 100);
  assert.equal(report.unclassified, 50);
  assert.equal(report.d30, 50);
});

test('local recalculation rebuilds missing legacy payment and return allocations', () => {
  const state = fixture({
    clients: [{ id: 'c2', openingDebt: 20 }],
    invoices: [{ id: 'invoice-1', clientId: 'c2', status: 'active', ts: 10, remaining: 50 }],
    payments: [{ id: 'payment-1', clientId: 'c2', ts: 20, amount: 25 }],
    returns: [{
      id: 'return-1', clientId: 'c2', invoiceId: 'invoice-1',
      ts: 30, refundType: 'credit', amount: 10
    }]
  });
  const h = createHarness(state);
  h.recalculateClientAllocationsLocalOnly('c2');

  assert.deepEqual(JSON.parse(JSON.stringify(state.payments[0].allocations)), [
    { clientId: 'c2', openingDebt: true, amount: 20, source: 'payment' },
    { invoiceId: 'invoice-1', amount: 5, source: 'payment' }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(state.returns[0].allocations)), [
    { invoiceId: 'invoice-1', amount: 10, source: 'return' }
  ]);
  assert.equal(state.clients[0].openingDebtSettled, 20);
  assert.equal(state.invoices[0].settled, 15);

  const report = h.computeWeeklyReconciliation();
  assert.equal(report.missingAllocationRecords, 0);
  assert.equal(report.allocationMismatchCount, 0);
  assert.equal(report.diff, 0);
  assert.equal(report.balanced, true);
});

test('weekly reconciliation checks stored allocations, not only the repeated balance formula', () => {
  const state = fixture({
    clients: [{ id: 'c2', openingDebt: 20, openingDebtSettled: 10, openingDebtPaymentSettled: 10, openingDebtReturnSettled: 0 }],
    invoices: [{ id: 'invoice-1', clientId: 'c2', status: 'active', remaining: 100, settled: 40, paymentSettled: 40, returnSettled: 0 }],
    directSales: [{ id: 'sale-1', clientId: 'c2', remaining: 50, settled: 10, paymentSettled: 10, returnSettled: 0 }],
    payments: [
      { id: 'pay-1', clientId: 'c2', amount: 40, allocations: [{ invoiceId: 'invoice-1', amount: 40 }] },
      { id: 'pay-2', clientId: 'c2', amount: 10, allocations: [{ directSaleId: 'sale-1', type: 'directSale', amount: 10 }] },
      { id: 'pay-3', clientId: 'c2', amount: 10, allocations: [{ clientId: 'c2', openingDebt: true, amount: 10 }] }
    ]
  });
  const h = createHarness(state);
  let report = h.computeWeeklyReconciliation();
  assert.equal(report.diff, 0);
  assert.equal(report.allocationMismatchCount, 0);
  assert.equal(report.missingAllocationRecords, 0);
  assert.equal(report.balanced, true);

  state.directSales[0].settled = 0;
  report = h.computeWeeklyReconciliation();
  assert.equal(report.allocationMismatchCount, 1);
  assert.equal(report.balanced, false);
});

test('weekly reconciliation refuses to claim success when legacy movements lack allocation metadata', () => {
  const state = fixture({
    invoices: [{ id: 'invoice-1', clientId: 'c2', status: 'active', remaining: 100, settled: 0 }],
    payments: [{ id: 'pay-legacy', clientId: 'c2', amount: 10 }]
  });
  const report = createHarness(state).computeWeeklyReconciliation();
  assert.equal(report.missingAllocationRecords, 1);
  assert.equal(report.balanced, false);
});
