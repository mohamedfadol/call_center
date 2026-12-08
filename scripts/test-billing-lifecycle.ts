import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import prisma from '../shared/prisma';
import { BillingTestClient } from './billing-test-client';
import { guard, seedFixtures } from './seed-billing-test-fixtures';
const client = new BillingTestClient();
const reason = 'Isolated billing QA test';
const results: { 
    test: string; 
    status: string; 
    details: string 
}[] = [];

async function test(name: string, fn: () => unknown | Promise<unknown>) { 
    try { 
        await fn(); results.push({ test: name, status: 'PASS', details: '' }); 
    } catch (e) { 
        results.push({ test: name, status: 'FAIL', details: String(e) }); 
    } 
    console.log(results[results.length - 1]); 
}

function calendar() { const ast = ts.createSourceFile('billing.routes.ts', readFileSync('src/modules/platform/subscriptions/billing.routes.ts', 'utf8'), ts.ScriptTarget.Latest, true); const fn = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'endDate'); assert.ok(fn); return vm.runInNewContext(ts.transpileModule(fn.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText + '\nendDate;') as (d: Date, i: string) => Date; }
const sub = (id: string) => prisma.organizationSubscription.findUniqueOrThrow({ where: { id } });
const inv = (id: string) => prisma.subscriptionInvoice.findUniqueOrThrow({ where: { id }, include: { payments: true } });
async function create(id: string, purpose = 'INITIAL') { const i = await client.request('/billing', { subscriptionId: id, purpose, discountAmount: '0', reason }, 201); assert.ok(i.id); return inv(i.id); }
async function issue(id: string) { await client.request(`/billing/${id}/issue`, { reason }); assert.equal((await inv(id)).status, 'OPEN'); }
async function pay(id: string, amount: string) { const p = await client.request(`/billing/${id}/payments`, { amount, provider: 'MANUAL', externalReference: `QA-${randomUUID()}`, reason }, 201); await client.request(`/billing/${id}/payments/${p.id}/confirm`, { reason }); return p.id; }
async function events(id: string, invoiceId: string) { return (await prisma.subscriptionEvent.findMany({ where: { subscriptionId: id, action: 'subscription.invoice_applied' } })).filter(e => (e.metadata as { invoiceId?: string } | null)?.invoiceId === invoiceId); }
async function activated(id: string, invoiceId: string) { const s = await sub(id), i = await inv(invoiceId); assert.equal(s.status, 'ACTIVE'); assert.equal(i.status, 'PAID'); assert.ok(i.appliedAt && s.periodStart && s.periodEnd); assert.equal(s.periodEnd.toISOString(), calendar()(s.periodStart, s.billingInterval).toISOString()); }
async function main() {
    guard(); 
    await client.login(); 
    const f = await seedFixtures(); 
    console.log('QA subscription IDs', Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.id]))); 
    let m = '', a = '', payment = '';
    await test('01 Monthly invoice creation', async () => { 
        const i = await create(f.monthly.id); 
        m = i.id; assert.equal(i.status, 'DRAFT'); 
        assert.ok(i.subtotal.eq(f.monthly.amount)); await issue(m); 
    });

    await test('02 Annual invoice creation', async () => { 
        const i = await create(f.annual.id); a = i.id; 
        assert.equal(i.status, 'DRAFT'); 
        assert.ok(i.subtotal.eq(f.annual.amount)); 
        await issue(a); 
    });
    
    await test('03 VAT calculation', async () => { 
        for (const id of [m, a]) { 
            const i = await inv(id); 
            const net = i.subtotal.minus(i.discountAmount); assert.ok(i.taxAmount.eq(net.times(i.taxRate).div(100).toDecimalPlaces(2))); 
            assert.ok(i.total.eq(net.plus(i.taxAmount))); 
        } 
    });

    await test('04 Partial payment', async () => { payment = await pay(m, '1.00'); const i = await inv(m), s = await sub(f.monthly.id); assert.equal(i.status, 'OPEN'); assert.equal(i.appliedAt, null); assert.equal(s.status, 'PENDING'); assert.equal(s.periodEnd, null); assert.equal((await events(s.id, m)).length, 0); });
    await test('05 Multiple payments', async () => { const i = await inv(m); await pay(m, i.total.minus(1).toFixed(2)); const after = await inv(m); const p = after.payments.filter(x => x.status === 'SUCCEEDED'); assert.equal(p.length, 2); assert.ok(p.reduce((sum, x) => sum.plus(x.amount), after.total.minus(after.total)).eq(after.total)); });
    await test('06 Monthly automatic activation', () => activated(f.monthly.id, m));
    await test('07 Annual automatic activation', async () => { await pay(a, (await inv(a)).total.toFixed(2)); await activated(f.annual.id, a); });
    await test('08 Subscription event history', async () => { for (const [s, i] of [[f.monthly.id, m], [f.annual.id, a]]) { const e = await events(s, i); assert.equal(e.length, 1); assert.equal(e[0].fromStatus, 'PENDING'); assert.equal(e[0].toStatus, 'ACTIVE'); } });
    async function renew(id: string) { const before = await sub(id); assert.ok(before.periodEnd); const i = await create(id, 'RENEWAL'); await issue(i.id); await pay(i.id, i.total.toFixed(2)); await activated(id, i.id); assert.equal((await sub(id)).periodEnd?.toISOString(), calendar()(before.periodEnd, before.billingInterval).toISOString()); assert.equal((await events(id, i.id)).length, 1); }
    await test('09 Monthly renewal', () => renew(f.monthly.id)); 
    await test('10 Annual renewal', () => renew(f.annual.id));
    await test('11 Duplicate payment protection', async () => { const before = await sub(f.monthly.id); await client.request(`/billing/${m}/payments/${payment}/confirm`, { reason }, 409); assert.equal((await sub(before.id)).periodEnd?.toISOString(), before.periodEnd?.toISOString()); assert.equal((await events(before.id, m)).length, 1); });
    await test('12 Suspended organization protection', async () => { const s = f.suspended, i = await create(s.id); await issue(i.id); await prisma.organization.update({ where: { id: s.organizationId }, data: { status: 'SUSPENDED' } }); await pay(i.id, i.total.toFixed(2)); const after = await inv(i.id); assert.equal(after.status, 'PAID'); assert.equal(after.appliedAt, null); assert.equal((await sub(s.id)).status, 'PENDING'); assert.equal((await prisma.organization.findUniqueOrThrow({ where: { id: s.organizationId } })).status, 'SUSPENDED'); assert.equal((await events(s.id, i.id)).length, 0); });
    await test('13 Canceled subscription protection', async () => { 
        const s = f.canceled, i = await create(s.id); 
        await issue(i.id); 
        await prisma.organizationSubscription.update({ 
            where: { id: s.id }, 
            data: { status: 'CANCELED', currentOrganizationId: null, canceledAt: new Date() } 
        }); await pay(i.id, i.total.toFixed(2)); assert.equal((await inv(i.id)).status, 'PAID'); assert.equal((await inv(i.id)).appliedAt, null); assert.equal((await sub(s.id)).status, 'CANCELED'); assert.equal((await events(s.id, i.id)).length, 0); });
    await test('14 Leap year calculation', () => { 
        assert.equal(calendar()(new Date('2028-02-29T14:00:00Z'), 'ANNUAL').toISOString(), '2029-02-28T14:00:00.000Z'); 
        assert.equal(calendar()(new Date('2028-01-31T14:00:00Z'), 'MONTHLY').toISOString(), '2028-02-29T14:00:00.000Z'); 
    });
    await test('15 End-of-month calculation', () => { for (const [start, end] of [['2027-01-31', '2027-02-28'], ['2027-03-31', '2027-04-30'], ['2026-12-31', '2027-01-31']]) assert.equal(calendar()(new Date(start + 'T14:00:00Z'), 'MONTHLY').toISOString(), end + 'T14:00:00.000Z'); });
    console.table(results); const passed = results.filter(r => r.status === 'PASS').length; console.table({ total: 15, passed, failed: 15 - passed }); process.exitCode = passed === 15 ? 0 : 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => { try { await client.logout(); } catch (e) { console.error('Logout failed', e); process.exitCode = 1; } finally { await prisma.$disconnect(); } });
