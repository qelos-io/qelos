import { QelosSDKOptions } from './types.js';
import BaseSDK from './base-sdk.js';
import { IPlan, ISubscription, ISubscriptionActivityItem, IInvoice, ICoupon, BillingCycle, CheckoutCustomer, BillableEntityType, CheckoutProviderOptions } from '@qelos/global-types';

export interface CheckoutRequest {
  /** Required when not providing `subscriptionId`. A dynamic plan also needs `amount` (admins only). */
  planId?: string;
  /** Required when not providing `subscriptionId`. */
  billingCycle?: BillingCycle;
  couponCode?: string;
  successUrl?: string;
  cancelUrl?: string;
  /**
   * Real-world identity of the billable entity. Passed through to the payment
   * provider (e.g. Sumit) so it can create a properly-named customer record
   * instead of falling back to the raw billable entity ID.
   */
  customer?: CheckoutCustomer;
  /**
   * When true, cancels any existing active or trialing subscription for the
   * authenticated billable entity before starting checkout (e.g. plan change).
   */
  reset?: boolean;
  /**
   * Pre-created subscription ID. For dynamic plans, an admin must have set
   * `dynamicAmount` on it before this checkout call will succeed.
   * When provided, `planId` and `billingCycle` are ignored.
   */
  subscriptionId?: string;
  /**
   * Admins only (ignored otherwise). With `planId`, creates a subscription for this
   * amount and checks it out in one call.
   */
  amount?: number;
  /** The account to bill. Defaults to the caller's; regular users may name only their own. */
  billableEntityType?: BillableEntityType;
  billableEntityId?: string;
  /**
   * Sumit payment page settings, e.g. `{ Language: 1 }` for English. Regular users may
   * set `Language` only.
   */
  providerOptions?: CheckoutProviderOptions;
  /**
   * Sumit keeps the name and e-mail it first saw for a customer. Set this to replace
   * them with the ones in `customer`.
   */
  updateCustomer?: boolean;
}

export interface CheckoutResponse {
  subscriptionId: string;
  checkoutUrl?: string;
  clientToken?: string;
}

export interface ValidateCouponResponse extends ICoupon {}

export default class QlPayments extends BaseSDK {
  private relativePath = '/api';

  constructor(options: QelosSDKOptions) {
    super(options);
  }

  getPlans(query?: { isActive?: boolean }) {
    const qs = query ? `?${new URLSearchParams(query as any)}` : '';
    return this.callJsonApi<IPlan[]>(`${this.relativePath}/plans/public${qs}`);
  }

  getPlan(planId: string) {
    return this.callJsonApi<IPlan>(`${this.relativePath}/plans/${planId}`);
  }

  /**
   * Creates a pending subscription for the authenticated user without initiating
   * payment. Use this as the first step for any plan, and the only step before
   * `checkout()` for dynamic plans (the admin must call `setSubscriptionDynamicAmount`
   * before the user can complete checkout).
   */
  subscribeToPlan(planId: string, billingCycle: BillingCycle, couponCode?: string) {
    return this.callJsonApi<ISubscription>(
      `${this.relativePath}/subscriptions`,
      {
        method: 'post',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ planId, billingCycle, couponCode }),
      },
    );
  }

  /**
   * Initiates a provider checkout session.
   *
   * **Static plans**: pass `planId` + `billingCycle` (a subscription is created
   * inline).
   *
   * **Dynamic plans**: an admin may pass `planId` + `billingCycle` + `amount`.
   * Otherwise the user must first call `subscribeToPlan()` to create a
   * pending subscription, then an admin must set the dynamic amount via
   * `setSubscriptionDynamicAmount()`. Only then should this method be called with
   * `subscriptionId` pointing to that pending subscription.
   */
  checkout(params: CheckoutRequest) {
    return this.callJsonApi<CheckoutResponse>(
      `${this.relativePath}/checkout`,
      {
        method: 'post',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
      },
    );
  }

  getMySubscription() {
    return this.callJsonApi<ISubscription>(`${this.relativePath}/subscriptions/me`);
  }

  /**
   * The activity timeline of a subscription (status changes, coupons and invoices),
   * newest first. Users can read their own subscription's activity; admins any.
   */
  getSubscriptionActivity(subscriptionId: string) {
    return this.callJsonApi<ISubscriptionActivityItem[]>(
      `${this.relativePath}/subscriptions/${subscriptionId}/activity`,
    );
  }

  cancelSubscription(subscriptionId: string) {
    return this.callJsonApi<ISubscription>(
      `${this.relativePath}/subscriptions/${subscriptionId}/cancel`,
      { method: 'put' },
    );
  }

  getInvoices(query?: { status?: string }) {
    const qs = query ? `?${new URLSearchParams(query as any)}` : '';
    return this.callJsonApi<IInvoice[]>(`${this.relativePath}/invoices${qs}`);
  }

  getInvoice(invoiceId: string) {
    return this.callJsonApi<IInvoice>(`${this.relativePath}/invoices/${invoiceId}`);
  }

  validateCoupon(code: string, planId?: string) {
    return this.callJsonApi<ValidateCouponResponse>(
      `${this.relativePath}/coupons/validate`,
      {
        method: 'post',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, planId }),
      },
    );
  }
}
