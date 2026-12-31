import type { CheckoutProviderOptions, SumitCheckoutOptions } from '@qelos/global-types';

type Check = (value: unknown) => boolean;

const text: Check = (value) => typeof value === 'string' && value.length > 0 && value.length <= 500;
const flag: Check = (value) => typeof value === 'boolean';
const whole = (min: number, max: number): Check => (value) => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

/** Only these reach the provider: the price, items, credentials and identifiers are never the caller's to set. */
const SUMIT_OPTIONS: Record<keyof SumitCheckoutOptions, Check> = {
  Language: whole(0, 3),
  MerchantNumber: text,
  Header: text,
  ExpirationHours: whole(1, 240),
  MaximumPayments: whole(0, 120),
  MinimumPaymentsCredit: whole(0, 120),
  DocumentDescription: text,
  DraftDocument: flag,
  SendUpdateByEmailAddress: text,
  UpdateCustomerOnSuccess: flag,
  UpdateOrganizationOnSuccess: flag,
  UpdateOrganizationOnFailure: flag,
  PreventSavingPaymentMethod: flag,
  TermsID: whole(1, Number.MAX_SAFE_INTEGER),
  VATIncluded: flag,
  VATRate: (value) => typeof value === 'number' && value >= 0 && value <= 100,
};

/** What a regular user may choose for their own checkout. */
const PUBLIC_OPTIONS = new Set(['Language']);

export function parseProviderOptions(input: unknown, isPrivileged: boolean): CheckoutProviderOptions | undefined {
  if (input === undefined || input === null) return undefined;

  const invalid = (message: string) => ({ code: 'INVALID_PROVIDER_OPTIONS', message });
  if (typeof input !== 'object' || Array.isArray(input)) throw invalid('providerOptions must be an object');

  const entries = Object.entries(input);
  for (const [key, value] of entries) {
    if (!Object.prototype.hasOwnProperty.call(SUMIT_OPTIONS, key)) throw invalid(`Unknown provider option: ${key}`);
    if (!isPrivileged && !PUBLIC_OPTIONS.has(key)) {
      throw { code: 'PROVIDER_OPTION_FORBIDDEN', message: `Provider option ${key} requires admin permissions` };
    }
    if (!SUMIT_OPTIONS[key](value)) throw invalid(`Invalid value for provider option: ${key}`);
  }

  return entries.length ? input as CheckoutProviderOptions : undefined;
}
