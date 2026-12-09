import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isRawIpTarget } from './middleware.js';

describe('isRawIpTarget', () => {
  it('returns true for a plain IPv4 URL', () => {
    assert.equal(isRawIpTarget('http://159.203.152.168'), true);
  });

  it('returns true for an IPv4 URL with a port', () => {
    assert.equal(isRawIpTarget('http://159.203.152.168:80'), true);
  });

  it('returns true for a bare IPv4 string', () => {
    assert.equal(isRawIpTarget('159.203.152.168'), true);
  });

  it('returns true for a bare IPv4 string with port', () => {
    assert.equal(isRawIpTarget('159.203.152.168:8080'), true);
  });

  it('returns true for localhost', () => {
    assert.equal(isRawIpTarget('http://localhost:3010'), true);
  });

  it('returns false for a named domain URL', () => {
    assert.equal(isRawIpTarget('https://admin.flaminga.earth'), false);
  });

  it('returns false for another named domain', () => {
    assert.equal(isRawIpTarget('https://api.qelos.io'), false);
  });

  it('returns false for a subdomain URL', () => {
    assert.equal(isRawIpTarget('https://my-app.qelos.app'), false);
  });
});
