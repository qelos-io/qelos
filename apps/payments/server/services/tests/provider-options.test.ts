import { describe, it } from 'node:test';
import assert from 'node:assert';
import { parseProviderOptions } from '../provider-options';

describe('parseProviderOptions', () => {
  it('lets a regular user choose the page language only', () => {
    assert.deepStrictEqual(parseProviderOptions({ Language: 1 }, false), { Language: 1 });
    for (const options of [{ VATIncluded: true }, { MerchantNumber: '123' }, { MaximumPayments: 12 }]) {
      assert.throws(() => parseProviderOptions(options, false), { code: 'PROVIDER_OPTION_FORBIDDEN' });
    }
  });

  it('never lets anyone replace the price, items or identifiers', () => {
    for (const key of ['Items', 'Credentials', 'ExternalIdentifier', 'Customer', 'RedirectURL', '__proto__', 'constructor']) {
      assert.throws(() => parseProviderOptions(JSON.parse(`{"${key}": 1}`), true), { code: 'INVALID_PROVIDER_OPTIONS' });
    }
  });

  it('rejects values of the wrong shape', () => {
    for (const options of [{ Language: 4 }, { Language: '1' }, { VATIncluded: 'false' }, { ExpirationHours: 241 }, 'x', []]) {
      assert.throws(() => parseProviderOptions(options, true), { code: 'INVALID_PROVIDER_OPTIONS' });
    }
  });

  it('treats no options as none', () => {
    assert.strictEqual(parseProviderOptions(undefined, false), undefined);
    assert.strictEqual(parseProviderOptions({}, false), undefined);
  });
});
