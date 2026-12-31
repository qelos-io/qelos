import { QelosSDKOptions } from '../types.js';
import BaseSDK from '../base-sdk.js';
import {
  IPlan, ISubscription, ISubscriptionActivityItem, ISubscriptionsSummary, IInvoice, ICoupon,
  BillableEntityType, SubscriptionStatus, InvoiceStatus, BillingCycle,
  IPaymentsConfigurationMetadata, CheckoutCustomer, CheckoutProviderOptions,
  IProviderPayment, IProviderPaymentsPage,
} from '@qelos/global-types';

export interface PaymentsConfigurationRecord {
  key: string;
  metadata: IPaymentsConfigurationMetadata;
}

export interface AdminCheckoutRequest {
  planId: string;
  billingCycle: BillingCycle;
  /** When omitted, the authenticated user / default billable entity is used (same as public checkout). */
  billableEntityType?: BillableEntityType;
  billableEntityId?: string;
  couponCode?: string;
  successUrl?: string;
  cancelUrl?: string;
  /** When true, cancels any existing active/trialing subscription before checkout. */
  reset?: boolean;
  /**
   * Admin-only. For plans with `dynamic: true`, sets the `dynamicAmount` on the
   * pending subscription before initiating checkout. Regular users cannot set this;
   * use `setSubscriptionDynamicAmount()` + a separate `checkout()` call instead.
   */
  amount?: number;
  /**
   * Real-world identity of the billable entity. Passed through to the payment
   * provider (e.g. Sumit) so it can create a properly-named customer record
   * instead of falling back to the raw billable entity ID.
   */
  customer?: CheckoutCustomer;
  /** Sumit payment page settings: language, terminal, VAT, installments and so on. */
  providerOptions?: CheckoutProviderOptions;
  /** Replace the name and e-mail Sumit holds for this customer with the ones in `customer`. */
  updateCustomer?: boolean;
}

export interface CreateSubscriptionData {
  planId: string;
  billingCycle: BillingCycle;
  billableEntityType: BillableEntityType;
  billableEntityId: string;
  /** Required for plans with `dynamic: true` before checkout can be initiated. */
  dynamicAmount?: number;
  couponCode?: string;
}

export interface AdminCheckoutResponse {
  subscriptionId: string;
  checkoutUrl?: string;
  clientToken?: string;
}

export default class QlPaymentsAdmin extends BaseSDK {
  constructor(private options: QelosSDKOptions) {
    super(options);
  }

  // --- Plans ---

  getPlans(query?: { isActive?: boolean }) {
    const qs = query ? `?${new URLSearchParams(query as any)}` : '';
    return this.callJsonApi<IPlan[]>(`/api/plans${qs}`);
  }

  getPlan(planId: string) {
    return this.callJsonApi<IPlan>(`/api/plans/${planId}`);
  }

  createPlan(data: Omit<IPlan, '_id' | 'tenant' | 'created'>) {
    return this.callJsonApi<IPlan>('/api/plans', {
      method: 'post',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
  }

  updatePlan(planId: string, data: Partial<IPlan>) {
    return this.callJsonApi<IPlan>(`/api/plans/${planId}`, {
      method: 'put',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
  }

  deletePlan(planId: string) {
    return this.callJsonApi<IPlan>(`/api/plans/${planId}`, { method: 'delete' });
  }

  /**
   * Start subscription checkout (same as `sdk.payments.checkout`, plus optional billable-entity overrides for admins).
   * For plans with `dynamic: true`, `amount` is required.
   */
  checkout(params: AdminCheckoutRequest) {
    return this.callJsonApi<AdminCheckoutResponse>('/api/checkout', {
      method: 'post',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
    });
  }

  // --- Provider payments (Sumit) ---

  /**
   * A one-off payment as the provider reports it. Confirm it before delivering what was
   * bought: check `valid`, `amount`, `currency`, `planId` and `billableEntityId`.
   * Payments that were not opened by this tenant's checkout are not found.
   */
  getProviderPayment(paymentId: string) {
    return this.callJsonApi<IProviderPayment>(`/api/payments/transactions/${encodeURIComponent(paymentId)}`);
  }

  /** Payments made between two dates, e.g. to catch buyers who never returned to the site. */
  getProviderPayments(query: { from: string; to: string; startIndex?: number }) {
    const qs = new URLSearchParams(query as any);
    return this.callJsonApi<IProviderPaymentsPage>(`/api/payments/transactions?${qs}`);
  }

  // --- Subscriptions ---

  getSubscriptions(query?: {
    billableEntityType?: BillableEntityType;
    billableEntityId?: string;
    status?: SubscriptionStatus;
  }) {
    const qs = query ? `?${new URLSearchParams(query as any)}` : '';
    return this.callJsonApi<ISubscription[]>(`/api/subscriptions${qs}`);
  }

  getSubscription(subscriptionId: string) {
    return this.callJsonApi<ISubscription>(`/api/subscriptions/${subscriptionId}`);
  }

  /**
   * Overview of the tenant's subscriptions: counts per status and plan, estimated MRR
   * (before coupons, fixed-price plans only) and the subscriptions that need attention
   * (past due, or pending for over a day). Aggregated server-side.
   */
  getSubscriptionsSummary(query?: { billableEntityType?: BillableEntityType }) {
    const qs = query ? `?${new URLSearchParams(query as any)}` : '';
    return this.callJsonApi<ISubscriptionsSummary>(`/api/subscriptions/summary${qs}`);
  }

  /**
   * The activity timeline of any subscription (recorded status changes and coupons merged
   * with its invoices), newest first.
   */
  getSubscriptionActivity(subscriptionId: string) {
    return this.callJsonApi<ISubscriptionActivityItem[]>(`/api/subscriptions/${subscriptionId}/activity`);
  }

  /**
   * Lists subscriptions for workspaces, with the related `Plan` populated in
   * place of `planId`. Useful for an admin panel showing which plan each
   * workspace is attached to.
   */
  getWorkspaceSubscriptions(query?: {
    billableEntityId?: string;
    planId?: string;
    status?: SubscriptionStatus;
  }) {
    const qs = query ? `?${new URLSearchParams(query as any)}` : '';
    return this.callJsonApi<(Omit<ISubscription, 'planId'> & { planId: IPlan })[]>(
      `/api/subscriptions/workspaces${qs}`,
    );
  }

  /**
   * Creates a pending subscription on behalf of any billable entity. Admins can
   * also set `dynamicAmount` here for dynamic plans, making the subscription
   * immediately ready for checkout.
   */
  createSubscription(data: CreateSubscriptionData) {
    return this.callJsonApi<ISubscription>('/api/subscriptions', {
      method: 'post',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
  }

  cancelSubscription(subscriptionId: string) {
    return this.callJsonApi<ISubscription>(
      `/api/subscriptions/${subscriptionId}/cancel`,
      { method: 'put' },
    );
  }

  /**
   * Sets or updates the dynamic amount for a pending subscription. Only admins
   * can call this. Must be done before a user can complete checkout on a dynamic plan.
   */
  setSubscriptionDynamicAmount(subscriptionId: string, amount: number) {
    return this.callJsonApi<ISubscription>(
      `/api/subscriptions/${subscriptionId}/dynamic-amount`,
      {
        method: 'put',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ amount }),
      },
    );
  }

  /**
   * Attaches a coupon (by code) to an existing subscription of any billable entity
   * (workspace or user), or removes it when `couponCode` is `null`. Admin only.
   */
  setSubscriptionCoupon(subscriptionId: string, couponCode: string | null) {
    return this.callJsonApi<ISubscription>(
      `/api/subscriptions/${subscriptionId}/coupon`,
      {
        method: 'put',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ couponCode }),
      },
    );
  }

  // --- Invoices ---

  getInvoices(query?: {
    billableEntityType?: BillableEntityType;
    billableEntityId?: string;
    status?: InvoiceStatus;
  }) {
    const qs = query ? `?${new URLSearchParams(query as any)}` : '';
    return this.callJsonApi<IInvoice[]>(`/api/invoices${qs}`);
  }

  getInvoice(invoiceId: string) {
    return this.callJsonApi<IInvoice>(`/api/invoices/${invoiceId}`);
  }

  // --- Coupons ---

  getCoupons(query?: { isActive?: boolean }) {
    const qs = query ? `?${new URLSearchParams(query as any)}` : '';
    return this.callJsonApi<ICoupon[]>(`/api/coupons${qs}`);
  }

  getCoupon(couponId: string) {
    return this.callJsonApi<ICoupon>(`/api/coupons/${couponId}`);
  }

  createCoupon(data: Omit<ICoupon, '_id' | 'tenant' | 'created' | 'currentRedemptions'>) {
    return this.callJsonApi<ICoupon>('/api/coupons', {
      method: 'post',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
  }

  updateCoupon(couponId: string, data: Partial<ICoupon>) {
    return this.callJsonApi<ICoupon>(`/api/coupons/${couponId}`, {
      method: 'put',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
  }

  deleteCoupon(couponId: string) {
    return this.callJsonApi<ICoupon>(`/api/coupons/${couponId}`, { method: 'delete' });
  }

  /** Load tenant payments settings (`payments-configuration`). */
  getPaymentsConfiguration() {
    return this.callJsonApi<PaymentsConfigurationRecord>('/api/payments/configuration');
  }

  /** Update tenant payments settings. Partial metadata is merged with the existing record. */
  updatePaymentsConfiguration(metadata: Partial<IPaymentsConfigurationMetadata>) {
    return this.callJsonApi<PaymentsConfigurationRecord>('/api/payments/configuration', {
      method: 'put',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ metadata }),
    });
  }
}
