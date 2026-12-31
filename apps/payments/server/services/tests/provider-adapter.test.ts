import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert';

const mockCallPluginsService = mock.fn();
const mockCallContentService = mock.fn();
const mockEmitPlatformEvent = mock.fn();

mock.module('@qelos/api-kit', {
  namedExports: {
    service: (name: string) => {
      if (name === 'PLUGINS') return mockCallPluginsService;
      if (name === 'CONTENT') return mockCallContentService;
      return mock.fn();
    },
    emitPlatformEvent: mockEmitPlatformEvent,
    getRouter: mock.fn(() => ({
      get: mock.fn().mockReturnThis(),
      post: mock.fn().mockReturnThis(),
      put: mock.fn().mockReturnThis(),
      delete: mock.fn().mockReturnThis(),
    })),
  },
});

describe('provider-adapter', async () => {
  const ProviderAdapter = await import('../provider-adapter');

  beforeEach(() => {
    mockCallPluginsService.mock.resetCalls();
    mockCallContentService.mock.resetCalls();
    mockEmitPlatformEvent.mock.resetCalls();
  });

  const basePlan = {
    _id: 'plan-1',
    name: 'Pro',
    monthlyPrice: 29,
    yearlyPrice: 290,
    currency: 'USD',
    externalIds: {
      paddle: { productId: 'prod-1', monthlyPriceId: 'pri-monthly', yearlyPriceId: 'pri-yearly' },
      paypal: { productId: 'paypal-plan-1' },
    },
  };

  const baseCheckoutParams: any = {
    plan: basePlan,
    billingCycle: 'monthly',
    billableEntityType: 'user',
    billableEntityId: 'user-1',
    amount: 29,
    currency: 'USD',
    successUrl: 'https://example.com/success',
    cancelUrl: 'https://example.com/cancel',
  };

  function mockIntegrationSourceMetadata(kind: string) {
    switch (kind) {
      case 'sumit':
        return { companyId: '476778618' };
      case 'paypal':
        return { clientId: 'paypal-client', environment: 'sandbox' };
      case 'paddle':
        return { environment: 'sandbox' };
      case 'dodopayments':
        return { environment: 'test' };
      default:
        return {};
    }
  }

  function mockPluginsWithIntegrationSource(kind: string, triggerResponse: any) {
    mockCallPluginsService.mock.mockImplementation(async (opts: any) => {
      if (opts.method === 'GET') {
        return {
          data: {
            kind,
            metadata: mockIntegrationSourceMetadata(kind),
          },
        };
      }

      return { data: triggerResponse };
    });
  }

  function mockPluginsRejectOnTrigger(kind: string, error: unknown) {
    mockCallPluginsService.mock.mockImplementation(async (opts: any) => {
      if (opts.method === 'GET') {
        return {
          data: {
            kind,
            metadata: mockIntegrationSourceMetadata(kind),
          },
        };
      }

      throw error;
    });
  }

  function getTriggerCallArgs() {
    const triggerCall = mockCallPluginsService.mock.calls.find((call) => call.arguments[0].method === 'POST');
    assert.ok(triggerCall, 'expected POST trigger call to plugins service');
    return triggerCall.arguments[0];
  }

  describe('Sumit settings, customers and payments', () => {
    const sumitParams = { ...baseCheckoutParams, customer: { name: 'Acme', email: 'a@acme.co' } };

    function triggers() {
      return mockCallPluginsService.mock.calls
        .filter((call) => call.arguments[0].method === 'POST')
        .map((call) => call.arguments[0].data);
    }

    it('passes provider options to the payment page', async () => {
      mockPluginsWithIntegrationSource('sumit', { RedirectURL: 'https://pay' });
      await ProviderAdapter.createCheckout('t1', 'src', 'sumit', {
        ...sumitParams,
        providerOptions: { Language: 1, MerchantNumber: '55', VATIncluded: false },
      });
      const [{ operation, payload }] = triggers();
      assert.strictEqual(operation, 'beginCheckoutRedirect');
      assert.strictEqual(payload.Language, 1);
      assert.strictEqual(payload.MerchantNumber, '55');
      assert.strictEqual(payload.VATIncluded, false);
    });

    it('updates the customer before the checkout when asked to', async () => {
      mockPluginsWithIntegrationSource('sumit', { RedirectURL: 'https://pay' });
      await ProviderAdapter.createCheckout('t1', 'src', 'sumit', { ...sumitParams, updateCustomer: true });
      const [update, redirect] = triggers();
      assert.strictEqual(update.operation, 'updateCustomer');
      assert.strictEqual(update.payload.Details.ExternalIdentifier, redirect.payload.Customer.ExternalIdentifier);
      assert.strictEqual(update.payload.Details.Name, 'Acme');
      assert.strictEqual(redirect.operation, 'beginCheckoutRedirect');
    });

    it('opens the checkout when there is no customer to update yet', async () => {
      mockCallPluginsService.mock.mockImplementation(async (opts: any) => {
        if (opts.method === 'GET') return { data: { kind: 'sumit', metadata: {} } };
        if (opts.data.operation === 'updateCustomer') throw new Error('not found');
        return { data: { RedirectURL: 'https://pay' } };
      });
      const result = await ProviderAdapter.createCheckout('t1', 'src', 'sumit', { ...sumitParams, updateCustomer: true });
      assert.strictEqual(result.checkoutUrl, 'https://pay');
      assert.strictEqual(mockEmitPlatformEvent.mock.callCount(), 0);
    });

    const external = (tenant: string) => JSON.stringify({ tenant, billableEntityType: 'workspace', billableEntityId: 'w1', planId: 'p1' });

    function mockPayments(response: any) {
      mockCallContentService.mock.mockImplementation(async () => ({
        data: { metadata: { providerSourceId: 'src', providerKind: 'sumit' } },
      }));
      mockPluginsWithIntegrationSource('sumit', response);
    }

    it('returns a payment opened by this tenant', async () => {
      mockPayments({ Payment: { ID: 9, ValidPayment: true, Amount: 10, Currency: 1, ExternalIdentifier: external('t1') } });
      const payment = await ProviderAdapter.getProviderPayment('t1', '9');
      assert.deepStrictEqual(
        [payment.id, payment.valid, payment.amount, payment.currency, payment.planId, payment.billableEntityId],
        ['9', true, 10, 'USD', 'p1', 'w1'],
      );
    });

    it('hides payments of another tenant, or of no checkout', async () => {
      for (const ExternalIdentifier of [external('t2'), 'free text', null]) {
        mockPayments({ Payment: { ID: 9, ValidPayment: true, Amount: 10, Currency: 1, ExternalIdentifier } });
        await assert.rejects(ProviderAdapter.getProviderPayment('t1', '9'), { code: 'PAYMENT_NOT_FOUND' });
      }
    });

    it('lists this tenant\'s payments and says where the next page starts', async () => {
      mockPayments({
        Payments: [{ ID: 1, ExternalIdentifier: external('t1'), Currency: 'ILS (0)' }, { ID: 2, ExternalIdentifier: external('t2') }],
        HasNextPage: true,
      });
      const page = await ProviderAdapter.listProviderPayments('t1', { from: '2026-01-01', to: '2026-01-02' });
      assert.deepStrictEqual(page.payments.map((p) => [p.id, p.currency]), [['1', 'ILS']]);
      assert.strictEqual(page.nextStartIndex, 1000);
    });
  });

  describe('getPaymentsConfiguration', () => {
    it('should return config from content service internal API', async () => {
      mockCallContentService.mock.mockImplementation(async () => ({
        data: {
          key: 'payments-configuration',
          metadata: {
            providerSourceId: 'src-1',
            providerKind: 'paddle',
          },
        },
      }));

      const config = await ProviderAdapter.getPaymentsConfiguration('tenant-1');
      assert.strictEqual(config.providerSourceId, 'src-1');
      assert.strictEqual(config.providerKind, 'paddle');

      const callArgs = mockCallContentService.mock.calls[0].arguments[0];
      assert.strictEqual(callArgs.url, '/internal-api/configurations/payments-configuration');
    });

    it('should normalize admin UI paymentSourceId and resolve providerKind from integration source', async () => {
      mockCallContentService.mock.mockImplementation(async () => ({
        data: {
          key: 'payments-configuration',
          metadata: {
            isEnabled: true,
            paymentSourceId: 'src-1',
          },
        },
      }));
      mockCallPluginsService.mock.mockImplementation(async () => ({
        data: {
          kind: 'paddle',
          metadata: { environment: 'sandbox' },
        },
      }));

      const config = await ProviderAdapter.getPaymentsConfiguration('tenant-1');
      assert.strictEqual(config.providerSourceId, 'src-1');
      assert.strictEqual(config.providerKind, 'paddle');
      assert.strictEqual(config.providerContext.providerSourceId, 'src-1');
      assert.strictEqual(config.providerContext.providerEnvironment, 'sandbox');
    });

    it('should throw PAYMENTS_NOT_CONFIGURED when config is missing', async () => {
      mockCallContentService.mock.mockImplementation(async () => ({ data: {} }));

      await assert.rejects(() => ProviderAdapter.getPaymentsConfiguration('tenant-1'), (e: any) => {
        assert.strictEqual(e.code, 'PAYMENTS_NOT_CONFIGURED');
        assert.match(e.message, /missing a payment provider integration source/);
        return true;
      });

      assert.strictEqual(mockEmitPlatformEvent.mock.callCount(), 1);
      const event = mockEmitPlatformEvent.mock.calls[0].arguments[0];
      assert.strictEqual(event.eventName, 'provider-call-failed');
      assert.strictEqual(event.source, 'payments:unknown');
      assert.strictEqual(event.metadata.operation, 'getPaymentsConfiguration');
      assert.strictEqual(event.metadata.code, 'PAYMENTS_NOT_CONFIGURED');
    });

    it('should throw PAYMENTS_NOT_CONFIGURED when content service returns 404', async () => {
      mockCallContentService.mock.mockImplementation(async () => {
        throw {
          response: {
            status: 404,
            data: { message: 'configuration not exists' },
          },
        };
      });

      await assert.rejects(() => ProviderAdapter.getPaymentsConfiguration('tenant-1'), (e: any) => {
        assert.strictEqual(e.code, 'PAYMENTS_NOT_CONFIGURED');
        assert.match(e.message, /payments-configuration/);
        return true;
      });
    });

    it('should throw when payments are disabled', async () => {
      mockCallContentService.mock.mockImplementation(async () => ({
        data: {
          metadata: {
            isEnabled: false,
            paymentSourceId: 'src-1',
            providerKind: 'paddle',
          },
        },
      }));

      await assert.rejects(() => ProviderAdapter.getPaymentsConfiguration('tenant-1'), (e: any) => {
        assert.strictEqual(e.code, 'PAYMENTS_NOT_CONFIGURED');
        assert.match(e.message, /disabled/);
        return true;
      });
    });

    it('should throw when providerSourceId is missing', async () => {
      mockCallContentService.mock.mockImplementation(async () => ({
        data: { metadata: { providerKind: 'paddle' } },
      }));

      await assert.rejects(() => ProviderAdapter.getPaymentsConfiguration('tenant-1'), (e: any) => {
        assert.strictEqual(e.code, 'PAYMENTS_NOT_CONFIGURED');
        return true;
      });
    });
  });

  describe('createCheckout', () => {
    describe('paddle', () => {
      it('should call plugins service with correct paddle params for monthly', async () => {
        mockPluginsWithIntegrationSource('paddle', {
          data: { id: 'sub_ext', checkout: { url: 'https://checkout.paddle.com/xxx' } },
        });

        const result = await ProviderAdapter.createCheckout('tenant-1', 'src-1', 'paddle', baseCheckoutParams);

        assert.strictEqual(result.checkoutUrl, 'https://checkout.paddle.com/xxx');
        assert.strictEqual(result.externalSubscriptionId, 'sub_ext');

        const callArgs = getTriggerCallArgs();
        assert.strictEqual(callArgs.method, 'POST');
        assert.strictEqual(callArgs.url, '/internal-api/integration-sources/src-1/trigger');
        assert.strictEqual(callArgs.data.operation, 'createSubscription');
        assert.deepStrictEqual(callArgs.data.payload.items, [{ price_id: 'pri-monthly', quantity: 1 }]);
      });

      it('should use yearly price ID for yearly billing', async () => {
        mockPluginsWithIntegrationSource('paddle', { data: { id: 'sub_ext' } });

        await ProviderAdapter.createCheckout('tenant-1', 'src-1', 'paddle', {
          ...baseCheckoutParams,
          billingCycle: 'yearly',
        });

        const callArgs = getTriggerCallArgs();
        assert.deepStrictEqual(callArgs.data.payload.items, [{ price_id: 'pri-yearly', quantity: 1 }]);
      });

      it('should throw MISSING_EXTERNAL_PRICE_ID when price ID is not configured', async () => {
        const noPricePlan = { ...basePlan, externalIds: {} };
        mockPluginsWithIntegrationSource('paddle', {});

        await assert.rejects(() => ProviderAdapter.createCheckout('tenant-1', 'src-1', 'paddle', {
          ...baseCheckoutParams,
          plan: noPricePlan,
        }), (e: any) => {
          assert.strictEqual(e.code, 'MISSING_EXTERNAL_PRICE_ID');
          return true;
        });

        assert.strictEqual(mockEmitPlatformEvent.mock.callCount(), 1);
        const event = mockEmitPlatformEvent.mock.calls[0].arguments[0];
        assert.strictEqual(event.eventName, 'checkout-failed');
        assert.strictEqual(event.source, 'payments:paddle');
        assert.strictEqual(event.metadata.code, 'MISSING_EXTERNAL_PRICE_ID');
        assert.strictEqual(event.metadata.providerSourceId, 'src-1');
        assert.strictEqual(event.metadata.providerEnvironment, 'sandbox');
      });

      it('should emit provider-call-failed when plugins trigger call rejects', async () => {
        const providerError = { code: 'PROVIDER_ERROR', message: 'Integration call failed', status: 502 };
        mockPluginsRejectOnTrigger('paddle', providerError);

        await assert.rejects(() => ProviderAdapter.createCheckout('tenant-1', 'src-1', 'paddle', baseCheckoutParams), (e: any) => {
          assert.strictEqual(e.code, 'PROVIDER_ERROR');
          return true;
        });

        assert.strictEqual(mockEmitPlatformEvent.mock.callCount(), 1);
        const event = mockEmitPlatformEvent.mock.calls[0].arguments[0];
        assert.strictEqual(event.eventName, 'provider-call-failed');
        assert.strictEqual(event.source, 'payments:paddle');
        assert.strictEqual(event.metadata.operation, 'createSubscription');
        assert.strictEqual(event.metadata.providerResponse.sourceId, 'src-1');
        assert.strictEqual(event.metadata.providerEnvironment, 'sandbox');
        assert.deepStrictEqual(event.metadata.providerResponse.payloadSummary, { keys: ['items', 'custom_data'] });
      });
    });

    describe('paypal', () => {
      it('should call plugins service with correct paypal params', async () => {
        mockPluginsWithIntegrationSource('paypal', {
          id: 'sub_pp_1',
          links: [{ rel: 'approve', href: 'https://paypal.com/approve/xxx' }],
        });

        const result = await ProviderAdapter.createCheckout('tenant-1', 'src-1', 'paypal', baseCheckoutParams);

        assert.strictEqual(result.checkoutUrl, 'https://paypal.com/approve/xxx');
        assert.strictEqual(result.externalSubscriptionId, 'sub_pp_1');

        const callArgs = getTriggerCallArgs();
        assert.strictEqual(callArgs.data.operation, 'createSubscription');
        assert.strictEqual(callArgs.data.payload.plan_id, 'paypal-plan-1');
        assert.strictEqual(callArgs.data.payload.application_context.return_url, 'https://example.com/success');
      });

      it('should throw MISSING_EXTERNAL_PRICE_ID when paypal product ID is missing', async () => {
        const noPricePlan = { ...basePlan, externalIds: {} };
        mockPluginsWithIntegrationSource('paypal', {});

        await assert.rejects(() => ProviderAdapter.createCheckout('tenant-1', 'src-1', 'paypal', {
          ...baseCheckoutParams,
          plan: noPricePlan,
        }), (e: any) => {
          assert.strictEqual(e.code, 'MISSING_EXTERNAL_PRICE_ID');
          return true;
        });
      });
    });

    describe('sumit', () => {
      it('should call plugins service with beginCheckoutRedirect params', async () => {
        mockPluginsWithIntegrationSource('sumit', {
          RedirectURL: 'https://sumit.co.il/pay/xxx',
        });

        const result = await ProviderAdapter.createCheckout('tenant-1', 'src-1', 'sumit', baseCheckoutParams);

        assert.strictEqual(result.checkoutUrl, 'https://sumit.co.il/pay/xxx');
        assert.ok(result.externalSubscriptionId);

        const callArgs = getTriggerCallArgs();
        assert.strictEqual(callArgs.data.operation, 'beginCheckoutRedirect');
        assert.strictEqual(callArgs.data.payload.Items[0].UnitPrice, 29);
        assert.strictEqual(callArgs.data.payload.Items[0].Currency, 'USD');
        assert.strictEqual(callArgs.data.payload.RedirectURL, 'https://example.com/success');
      });

      it('should include tenant in ExternalIdentifier payload', async () => {
        mockPluginsWithIntegrationSource('sumit', { RedirectURL: 'https://sumit.co.il/pay/yyy' });

        await ProviderAdapter.createCheckout('tenant-1', 'src-1', 'sumit', baseCheckoutParams);

        const callArgs = getTriggerCallArgs();
        const externalIdentifier = JSON.parse(callArgs.data.payload.ExternalIdentifier);
        assert.strictEqual(externalIdentifier.tenant, 'tenant-1');
        assert.strictEqual(externalIdentifier.planId, 'plan-1');
      });

      it('should send the real customer name/contact details instead of the raw billable entity ID', async () => {
        mockPluginsWithIntegrationSource('sumit', { RedirectURL: 'https://sumit.co.il/pay/zzz' });

        await ProviderAdapter.createCheckout('tenant-1', 'src-1', 'sumit', {
          ...baseCheckoutParams,
          customer: {
            name: 'Jane Doe',
            nameForInvoice: 'Acme Inc.',
            email: 'jane@acme.example',
            phone: '+1-555-0100',
            address: '1 Main St',
            city: 'Springfield',
          },
        });

        const callArgs = getTriggerCallArgs();
        assert.strictEqual(callArgs.data.payload.Customer.Name, 'Jane Doe');
        assert.strictEqual(callArgs.data.payload.Customer.NameForInvoice, 'Acme Inc.');
        assert.strictEqual(callArgs.data.payload.Customer.EmailAddress, 'jane@acme.example');
        assert.strictEqual(callArgs.data.payload.Customer.Phone, '+1-555-0100');
        assert.strictEqual(callArgs.data.payload.Customer.Address, '1 Main St');
        assert.strictEqual(callArgs.data.payload.Customer.City, 'Springfield');
      });

      it('should fall back to the raw billable entity ID only when no customer data is provided', async () => {
        mockPluginsWithIntegrationSource('sumit', { RedirectURL: 'https://sumit.co.il/pay/www' });

        await ProviderAdapter.createCheckout('tenant-1', 'src-1', 'sumit', baseCheckoutParams);

        const callArgs = getTriggerCallArgs();
        assert.strictEqual(callArgs.data.payload.Customer.Name, 'user-1');
      });
    });

    describe('dodopayments', () => {
      const dodoBasePlan = {
        ...basePlan,
        externalIds: {
          ...basePlan.externalIds,
          dodopayments: { monthlyPriceId: 'dodo-monthly-price', yearlyPriceId: 'dodo-yearly-price' },
        },
      };

      it('should call plugins service with createSubscription for monthly billing', async () => {
        mockPluginsWithIntegrationSource('dodopayments', {
          payment_link: 'https://checkout.dodopayments.com/xxx',
          subscription_id: 'sub_dodo_1',
        });

        const result = await ProviderAdapter.createCheckout('tenant-1', 'src-1', 'dodopayments', {
          ...baseCheckoutParams,
          plan: dodoBasePlan,
        });

        assert.strictEqual(result.checkoutUrl, 'https://checkout.dodopayments.com/xxx');
        assert.strictEqual(result.externalSubscriptionId, 'sub_dodo_1');

        const callArgs = getTriggerCallArgs();
        assert.strictEqual(callArgs.data.operation, 'createSubscription');
        assert.strictEqual(callArgs.data.payload.product_id, 'dodo-monthly-price');
      });

      it('should use yearly price ID for yearly billing', async () => {
        mockPluginsWithIntegrationSource('dodopayments', {
          payment_link: 'https://checkout.dodopayments.com/yyy',
          subscription_id: 'sub_dodo_2',
        });

        await ProviderAdapter.createCheckout('tenant-1', 'src-1', 'dodopayments', {
          ...baseCheckoutParams,
          plan: dodoBasePlan,
          billingCycle: 'yearly',
        });

        const callArgs = getTriggerCallArgs();
        assert.strictEqual(callArgs.data.payload.product_id, 'dodo-yearly-price');
      });

      it('should throw MISSING_EXTERNAL_PRICE_ID when price ID is not configured', async () => {
        const noPricePlan = { ...basePlan, externalIds: {} };
        mockPluginsWithIntegrationSource('dodopayments', {});

        await assert.rejects(() => ProviderAdapter.createCheckout('tenant-1', 'src-1', 'dodopayments', {
          ...baseCheckoutParams,
          plan: noPricePlan,
        }), (e: any) => {
          assert.strictEqual(e.code, 'MISSING_EXTERNAL_PRICE_ID');
          return true;
        });
      });
    });

    it('should throw UNSUPPORTED_PROVIDER for unknown provider', async () => {
      mockPluginsWithIntegrationSource('stripe', {});

      await assert.rejects(() => ProviderAdapter.createCheckout('tenant-1', 'src-1', 'stripe', baseCheckoutParams), (e: any) => {
        assert.strictEqual(e.code, 'UNSUPPORTED_PROVIDER');
        return true;
      });
    });
  });

  describe('cancelProviderSubscription', () => {
    it('should call paddle cancel with correct params', async () => {
      mockPluginsWithIntegrationSource('paddle', { success: true });

      const result = await ProviderAdapter.cancelProviderSubscription(
        'tenant-1', 'src-1', 'paddle', 'sub_ext_1',
      );

      assert.strictEqual(result.success, true);

      const callArgs = getTriggerCallArgs();
      assert.strictEqual(callArgs.data.operation, 'cancelSubscription');
      assert.strictEqual(callArgs.data.payload.subscriptionId, 'sub_ext_1');
      assert.strictEqual(callArgs.data.payload.effective_from, 'next_billing_period');
    });

    it('should call dodopayments cancel with correct params', async () => {
      mockPluginsWithIntegrationSource('dodopayments', {});

      await ProviderAdapter.cancelProviderSubscription('tenant-1', 'src-1', 'dodopayments', 'sub_dodo_1');

      const callArgs = getTriggerCallArgs();
      assert.strictEqual(callArgs.data.operation, 'cancelSubscription');
      assert.strictEqual(callArgs.data.payload.subscription_id, 'sub_dodo_1');
    });

    it('should throw UNSUPPORTED_PROVIDER for unknown provider', async () => {
      mockPluginsWithIntegrationSource('stripe', {});

      await assert.rejects(() => ProviderAdapter.cancelProviderSubscription('tenant-1', 'src-1', 'stripe', 'sub-1'), (e: any) => {
        assert.strictEqual(e.code, 'UNSUPPORTED_PROVIDER');
        return true;
      });
    });
  });

  describe('getProviderSubscription', () => {
    it('should call dodopayments getSubscription with correct params', async () => {
      mockPluginsWithIntegrationSource('dodopayments', { id: 'sub_dodo_1', status: 'active' });

      await ProviderAdapter.getProviderSubscription('tenant-1', 'src-1', 'dodopayments', 'sub_dodo_1');

      const callArgs = getTriggerCallArgs();
      assert.strictEqual(callArgs.data.operation, 'getSubscription');
      assert.strictEqual(callArgs.data.payload.subscription_id, 'sub_dodo_1');
    });

    it('should throw UNSUPPORTED_PROVIDER for unsupported provider', async () => {
      mockPluginsWithIntegrationSource('paypal', {});

      await assert.rejects(
        () => ProviderAdapter.getProviderSubscription('tenant-1', 'src-1', 'paypal', 'sub-1'),
        (e: any) => {
          assert.strictEqual(e.code, 'UNSUPPORTED_PROVIDER');
          return true;
        },
      );
    });
  });
});
