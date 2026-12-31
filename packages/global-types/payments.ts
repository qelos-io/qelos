/** Determines whether billing is tied to individual users (B2C) or workspaces (B2B). */
export type BillableEntityType = 'user' | 'workspace';

/** Lifecycle states of a subscription. */
export type SubscriptionStatus = 'pending' | 'active' | 'canceled' | 'past_due' | 'trialing' | 'expired';

/** Supported billing intervals. */
export type BillingCycle = 'monthly' | 'yearly';

/** Payment status of an invoice. */
export type InvoiceStatus = 'paid' | 'pending' | 'failed' | 'refunded';

/** Type of discount a coupon provides. */
export type CouponDiscountType = 'percentage' | 'fixed';

/** Unit used to express a coupon's post-redemption benefit duration. */
export type CouponBenefitDurationUnit = 'days' | 'months';

/**
 * Real-world identity of the billable entity, passed through checkout so payment
 * providers (e.g. Sumit) can create a properly-named customer record instead of
 * falling back to the raw billable entity ID.
 */
export interface CheckoutCustomer {
  name?: string;
  /** Legal/invoice name, e.g. a company name distinct from the contact's personal name. */
  nameForInvoice?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  /** Company tax/VAT identifier. */
  taxId?: string;
}

/**
 * Sumit payment page options, named as Sumit names them. Regular users may set `Language` only; the rest are for
 * privileged callers, since they change what is charged, where it is charged or who is notified.
 */
export interface SumitCheckoutOptions {
  /** Payment page language: 0 Hebrew (default), 1 English, 2 Arabic, 3 Spanish. */
  Language?: 0 | 1 | 2 | 3;
  /** Card terminal. Defaults to the company's. */
  MerchantNumber?: string;
  /** Payment page header. Defaults to the company name. */
  Header?: string;
  /** Hours until the payment page expires (default 1, at most 240). */
  ExpirationHours?: number;
  /** Installments allowed on the payment page; 0 disables them. */
  MaximumPayments?: number;
  MinimumPaymentsCredit?: number;
  /** Printed on the accounting document. */
  DocumentDescription?: string;
  DraftDocument?: boolean;
  /** Address that receives the result document. */
  SendUpdateByEmailAddress?: string;
  UpdateCustomerOnSuccess?: boolean;
  UpdateOrganizationOnSuccess?: boolean;
  UpdateOrganizationOnFailure?: boolean;
  PreventSavingPaymentMethod?: boolean;
  /** Purchase page terms. */
  TermsID?: number;
  /** Whether the price includes VAT. Qelos sends `true` when omitted. */
  VATIncluded?: boolean;
  VATRate?: number;
}

/** Settings of one checkout that only the payment provider understands. Currently Sumit only. */
export type CheckoutProviderOptions = SumitCheckoutOptions;

/** A one-off payment as the provider reports it, for confirming it before delivering what was bought. */
export interface IProviderPayment {
  id: string;
  /** Whether the provider charged it successfully. */
  valid: boolean;
  amount: number;
  /** ISO code for ILS, USD and EUR; otherwise the provider's own value. */
  currency: string;
  date?: string;
  status?: string;
  customerId?: string;
  documentId?: string;
  /** What the checkout was opened for. */
  planId?: string;
  billableEntityType?: BillableEntityType;
  billableEntityId?: string;
}

export interface IProviderPaymentsPage {
  payments: IProviderPayment[];
  /** `startIndex` of the next page; absent on the last one. */
  nextStartIndex?: number;
}

/** Tenant payments settings stored in the `payments-configuration` configuration key. */
export interface IPaymentsConfigurationMetadata {
  isEnabled?: boolean;
  /** Integration source `_id` (admin UI field name). */
  paymentSourceId?: string;
  /** Same as `paymentSourceId`; normalized by the payments service when loading config. */
  providerSourceId?: string;
  providerKind?: 'paddle' | 'paypal' | 'sumit' | 'dodopayments' | string;
  defaultCurrency?: string;
  gracePeriodDays?: number;
  /** Default redirect URL after successful checkout (required for Sumit unless overridden per checkout). */
  successUrl?: string;
  /** Default redirect URL when the user cancels checkout (required for Sumit unless overridden per checkout). */
  cancelUrl?: string;
  webhookSecret?: string;
}

/**
 * Arbitrary limits associated with a plan (e.g. max users, storage quota).
 * Keys are limit names; values can be numbers, booleans, or strings.
 */
export interface IPlanLimits {
  [key: string]: number | boolean | string;
}

/**
 * Maps payment provider kinds to their external product/price identifiers.
 * Used to link internal plans to provider-specific entities.
 */
export interface IPlanExternalIds {
  [providerKind: string]: {
    productId?: string;
    monthlyPriceId?: string;
    yearlyPriceId?: string;
  };
}

/** A pricing plan that users or workspaces can subscribe to. */
export interface IPlan {
  _id?: string;
  /** Tenant identifier for multi-tenant isolation. */
  tenant: string;
  name: string;
  description?: string;
  /** Human-readable feature descriptions displayed on pricing pages. */
  features: string[];
  monthlyPrice: number;
  yearlyPrice: number;
  /** ISO 4217 currency code (e.g. "USD", "EUR"). */
  currency: string;
  isActive: boolean;
  /** Controls display order — lower numbers appear first. */
  sortOrder: number;
  /**
   * When `true`, the price is not fixed — it is calculated at checkout time
   * (e.g. per-user, per-item, or otherwise variable). `monthlyPrice` /
   * `yearlyPrice` are ignored for dynamic plans; the caller must supply an
   * `amount` at checkout instead.
   */
  dynamic?: boolean;
  limits?: IPlanLimits;
  externalIds?: IPlanExternalIds;
  metadata?: Record<string, any>;
  created?: Date;
}

/** What changed on a subscription; recorded in `ISubscription.history`. */
export type SubscriptionHistoryType = 'created' | 'status_changed' | 'canceled' | 'coupon_applied' | 'coupon_removed';

/** A recorded change to a subscription (kept to the most recent 100 entries). */
export interface ISubscriptionHistoryEntry {
  type: SubscriptionHistoryType;
  at: Date | string;
  /** Previous status, for `status_changed` and `canceled`. */
  from?: SubscriptionStatus;
  /** New status, for `created`, `status_changed` and `canceled`. */
  to?: SubscriptionStatus;
  /** Coupon code, for `coupon_applied`. */
  couponCode?: string;
}

/** One line of a subscription's activity timeline (history entries merged with its invoices). */
export type SubscriptionActivityKind =
  | 'subscription.created'
  | 'subscription.status_changed'
  | 'subscription.canceled'
  | 'coupon.applied'
  | 'coupon.removed'
  | 'invoice.paid'
  | 'invoice.pending'
  | 'invoice.failed'
  | 'invoice.refunded';

export interface ISubscriptionActivityItem {
  kind: SubscriptionActivityKind;
  at: Date | string;
  from?: SubscriptionStatus;
  to?: SubscriptionStatus;
  couponCode?: string;
  /** Invoice fields, for `invoice.*` items. */
  invoiceId?: string;
  amount?: number;
  currency?: string;
  invoiceUrl?: string;
}

/** A subscription linking a billable entity to a plan. */
export interface ISubscription {
  _id?: string;
  tenant: string;
  /** Reference to the subscribed plan. */
  planId: string;
  billableEntityType: BillableEntityType;
  billableEntityId: string;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
  /** Provider-side subscription identifier for reconciliation. */
  externalSubscriptionId?: string;
  /** Integration source ID used for this subscription's provider calls. */
  providerId?: string;
  /** Payment provider kind (e.g. "paddle", "paypal", "sumit"). */
  providerKind?: string;
  couponId?: string;
  /**
   * When the applied coupon's discounted/free benefit period ends (set when a coupon with
   * `benefitDurationUnit`/`benefitDurationValue` is redeemed). After this date, billing
   * reverts to the plan's standard price. Unset if no time-limited coupon benefit applies.
   */
  couponBenefitEndsAt?: Date;
  /**
   * Admin-configured charge amount for dynamic-priced plans. Only admins may
   * set this field; it is read by the checkout service when `IPlan.dynamic` is
   * `true`. Must be set before checkout can proceed on a dynamic plan.
   */
  dynamicAmount?: number;
  /** Most recent changes (status transitions, coupons). Use the activity endpoint for a merged timeline. */
  history?: ISubscriptionHistoryEntry[];
  metadata?: Record<string, any>;
  created?: Date;
}

/** Counts of subscriptions per status (every status is present, possibly 0). */
export type SubscriptionStatusCounts = Record<SubscriptionStatus, number>;

/** Estimated recurring revenue in one currency. */
export interface ISubscriptionsMrr {
  /** ISO 4217 currency code. */
  currency: string;
  /** Estimated monthly recurring revenue (yearly plans count as 1/12). */
  amount: number;
}

/** A subscription that needs an admin's attention. */
export interface ISubscriptionAttentionItem {
  subscriptionId: string;
  billableEntityType: BillableEntityType;
  billableEntityId: string;
  planId: string;
  status: 'past_due' | 'pending';
  /** When the subscription entered this status (falls back to its creation date). */
  since: Date | string;
}

/** Admin overview of a tenant's subscriptions. */
export interface ISubscriptionsSummary {
  byStatus: SubscriptionStatusCounts;
  /** Subscriptions that currently count as customers: active, trialing and past due. */
  live: number;
  /** Subscribers per plan, live subscriptions only, largest first. */
  byPlan: { planId: string; name: string; count: number }[];
  /**
   * Estimated MRR from live subscriptions on fixed-price plans, before coupons and
   * excluding anything the payment provider actually charged. Dynamic plans are not included.
   */
  mrr: ISubscriptionsMrr[];
  /** Live subscriptions on dynamic-price plans (not included in `mrr`). */
  dynamicCount: number;
  /** Past-due and long-pending subscriptions, oldest first (up to 10). */
  attention: ISubscriptionAttentionItem[];
}

/** A single line item within an invoice. */
export interface IInvoiceItem {
  description: string;
  amount: number;
  quantity: number;
}

/** An invoice record for a payment event. */
export interface IInvoice {
  _id?: string;
  tenant: string;
  subscriptionId?: string;
  billableEntityType: BillableEntityType;
  billableEntityId: string;
  amount: number;
  /** ISO 4217 currency code. */
  currency: string;
  status: InvoiceStatus;
  /** Provider-side invoice identifier. */
  externalInvoiceId?: string;
  providerKind?: string;
  /** URL to download/view the invoice from the provider. */
  invoiceUrl?: string;
  paidAt?: Date;
  periodStart?: Date;
  periodEnd?: Date;
  items: IInvoiceItem[];
  created?: Date;
}

/** A discount coupon that can be applied during checkout. */
export interface ICoupon {
  _id?: string;
  tenant: string;
  /** Unique coupon code entered by users. */
  code: string;
  discountType: CouponDiscountType;
  /** For percentage: 0–100. For fixed: absolute amount in the coupon's currency. */
  discountValue: number;
  /** ISO 4217 currency code — relevant for fixed-amount discounts. */
  currency?: string;
  /** `null` or `undefined` means unlimited redemptions. */
  maxRedemptions?: number;
  currentRedemptions: number;
  validFrom?: Date;
  validUntil?: Date;
  /**
   * Unit for the post-redemption benefit duration (how long the discount/free period lasts
   * for the redeeming subscriber once applied). Distinct from `validFrom`/`validUntil`, which
   * only gate whether the coupon can currently be redeemed. Unset means the discount applies
   * for the life of the subscription.
   */
  benefitDurationUnit?: CouponBenefitDurationUnit;
  /** Length of the post-redemption benefit, in `benefitDurationUnit` units. */
  benefitDurationValue?: number;
  /** Empty array means the coupon applies to all plans. */
  applicablePlanIds: string[];
  isActive: boolean;
  created?: Date;
}
