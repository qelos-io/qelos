import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as adminModule from '@qelos/sdk/administrator';
import { createMockQelos, PERSONA_HEADER } from '../src/index.js';
import { providerOptionsProblem } from '../src/payments/rules.js';

const loaded: any = adminModule;
const Admin: new (options: any) => any = loaded.default?.default ?? loaded.default ?? loaded;
const service = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'apps', 'payments', 'server', 'services', 'provider-options');

const personas = [{ email: 'admin@x.com', roles: ['admin'] }, { email: 'user@x.com', roles: ['user'] }];
const plan = { _id: 'dyn', name: 'Credits', dynamic: true, monthlyPrice: 0, yearlyPrice: 0, currency: 'USD', isActive: true };

function setup(providerKind = 'sumit') {
  const configurations = [{ key: 'payments-configuration', metadata: { isEnabled: true, providerKind, providerSourceId: 'src', successUrl: 'https://a.co/ok', cancelUrl: 'https://a.co/no' } }];
  const mock = createMockQelos({ logger: () => {}, seed: { personas, configurations, pricingPlans: [plan] } as any });
  const sdk = new Admin({ appUrl: 'http://qelos.mock', fetch: mock.fetch, extraHeaders: async () => ({ [PERSONA_HEADER]: 'admin@x.com' }) });
  const checkout = (extra: object = {}) =>
    sdk.managePayments.checkout({ planId: 'dyn', billingCycle: 'monthly', amount: 25, billableEntityType: 'workspace', billableEntityId: 'w1', ...extra });
  return { mock, payments: sdk.managePayments, checkout };
}

describe('checkout options and one-off payments', () => {
  test('refuses the provider options the service refuses, with the same code and message', async () => {
    const loadedService: any = await import(service);
    const parse = loadedService.parseProviderOptions ?? loadedService.default.parseProviderOptions;
    const inputs: unknown[] = [
      undefined, {}, 'x', [], { Language: 1 }, { Language: 9 }, { Items: [] }, { constructor: 1 }, { VATIncluded: false },
      { MerchantNumber: '1' }, { MerchantNumber: '' }, { ExpirationHours: 300 }, { VATRate: 17 }, { TermsID: 0 }, { MaximumPayments: 3 },
    ];
    for (const input of inputs) {
      for (const privileged of [true, false]) {
        let real: { code: string; message: string } | undefined;
        try {
          parse(input, privileged);
        } catch (e: any) {
          real = { code: e.code, message: e.message };
        }
        assert.deepEqual(providerOptionsProblem(input, privileged), real, `${JSON.stringify(input)} ${privileged}`);
      }
    }
  });

  test('a paid Sumit checkout can be looked up and listed', async () => {
    const { mock, payments, checkout } = setup();
    const { subscriptionId } = await checkout({ providerOptions: { Language: 1, MerchantNumber: '55' }, updateCustomer: true, customer: { name: 'Acme' } });
    const { payment } = mock.payments.pay(subscriptionId);
    const found = await payments.getProviderPayment(payment!.id);
    assert.deepEqual(
      [found.id, found.valid, found.amount, found.currency, found.planId, found.billableEntityType, found.billableEntityId],
      [payment!.id, true, 25, 'USD', 'dyn', 'workspace', 'w1'],
    );
    const range = { from: '2000-01-01', to: '2100-01-01' };
    assert.deepEqual((await payments.getProviderPayments(range)).payments, [found]);
    assert.deepEqual((await payments.getProviderPayments({ ...range, to: '2000-01-02' })).payments, []);
    await assert.rejects(payments.getProviderPayment('999'), /Payment not found/);
  });

  test('is for administrators', async () => {
    const { mock } = setup();
    const res = await mock.fetch('/api/payments/transactions/1000', { headers: { [PERSONA_HEADER]: 'user@x.com' } });
    assert.equal(res.status, 401);
  });

  test('other providers take no options and report no payments', async () => {
    const { payments, checkout } = setup('paddle');
    await assert.rejects(checkout({ providerOptions: { Language: 1 } }), /supported by the Sumit payment provider only/);
    await assert.rejects(payments.getProviderPayment('1000'), /requires the Sumit payment provider/);
  });
});
