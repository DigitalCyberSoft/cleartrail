import { isLocalUrl, validateProtocol, isSafeRedirectTarget } from '../../src/core/url-security';
import { UnsupportedProtocolError } from '../../src/core/errors';

describe('isLocalUrl', () => {
  it('detects localhost', () => {
    expect(isLocalUrl('http://localhost/path')).toBe(true);
    expect(isLocalUrl('http://localhost.localdomain/')).toBe(true);
  });

  it('detects loopback IPv4', () => {
    expect(isLocalUrl('http://127.0.0.1/')).toBe(true);
    expect(isLocalUrl('http://127.0.0.1:8080/api')).toBe(true);
  });

  it('detects private IPv4 ranges', () => {
    expect(isLocalUrl('http://10.0.0.1/')).toBe(true);
    expect(isLocalUrl('http://10.255.255.255/')).toBe(true);
    expect(isLocalUrl('http://172.16.0.1/')).toBe(true);
    expect(isLocalUrl('http://172.31.255.255/')).toBe(true);
    expect(isLocalUrl('http://192.168.1.1/')).toBe(true);
    expect(isLocalUrl('http://192.168.0.100/')).toBe(true);
  });

  it('does not flag public IPs', () => {
    expect(isLocalUrl('http://8.8.8.8/')).toBe(false);
    expect(isLocalUrl('http://1.1.1.1/')).toBe(false);
    expect(isLocalUrl('http://172.15.255.255/')).toBe(false); // just outside 172.16/12
    expect(isLocalUrl('http://172.32.0.1/')).toBe(false);
  });

  it('detects cloud metadata endpoints', () => {
    expect(isLocalUrl('http://169.254.169.254/latest/meta-data')).toBe(true);
    expect(isLocalUrl('http://metadata.google.internal/')).toBe(true);
    expect(isLocalUrl('http://metadata.goog/')).toBe(true);
  });

  it('detects .internal suffix', () => {
    expect(isLocalUrl('http://anything.internal/')).toBe(true);
    expect(isLocalUrl('http://corp.internal:9090/')).toBe(true);
  });

  it('detects IPv6 loopback', () => {
    expect(isLocalUrl('http://[::1]/')).toBe(true);
  });

  it('detects IPv6 link-local', () => {
    expect(isLocalUrl('http://[fe80::1]/')).toBe(true);
  });

  it('detects IPv6 unique local', () => {
    expect(isLocalUrl('http://[fd00::1]/')).toBe(true);
    expect(isLocalUrl('http://[fc00::1]/')).toBe(true);
  });

  it('detects decimal IP (2130706433 = 127.0.0.1)', () => {
    expect(isLocalUrl('http://2130706433/')).toBe(true);
  });

  it('detects hex IP (0x7f000001 = 127.0.0.1)', () => {
    expect(isLocalUrl('http://0x7f000001/')).toBe(true);
  });

  it('detects octal IP (0177.0.0.1 = 127.0.0.1)', () => {
    expect(isLocalUrl('http://0177.0.0.1/')).toBe(true);
  });

  it('detects decimal private IP (167772161 = 10.0.0.1)', () => {
    expect(isLocalUrl('http://167772161/')).toBe(true);
  });

  it('detects IPv4-mapped IPv6 (::ffff:127.0.0.1)', () => {
    expect(isLocalUrl('http://[::ffff:127.0.0.1]/')).toBe(true);
  });

  it('detects IPv4-mapped IPv6 private (::ffff:10.0.0.1)', () => {
    expect(isLocalUrl('http://[::ffff:10.0.0.1]/')).toBe(true);
  });

  it('does not flag public decimal IP', () => {
    expect(isLocalUrl('http://134744072/')).toBe(false); // 8.8.8.8
  });

  it('allows normal domains', () => {
    expect(isLocalUrl('https://google.com/')).toBe(false);
    expect(isLocalUrl('https://example.com/path')).toBe(false);
  });

  it('detects link-local IPv4', () => {
    expect(isLocalUrl('http://169.254.1.1/')).toBe(true);
  });

  it('detects 0.0.0.0', () => {
    expect(isLocalUrl('http://0.0.0.0/')).toBe(true);
  });
});

describe('validateProtocol', () => {
  it('allows http and https', () => {
    expect(() => validateProtocol('http://example.com')).not.toThrow();
    expect(() => validateProtocol('https://example.com')).not.toThrow();
  });

  it('blocks javascript:', () => {
    expect(() => validateProtocol('javascript:alert(1)')).toThrow(UnsupportedProtocolError);
  });

  it('blocks data:', () => {
    expect(() => validateProtocol('data:text/html,<h1>hi</h1>')).toThrow(UnsupportedProtocolError);
  });

  it('blocks file:', () => {
    expect(() => validateProtocol('file:///etc/passwd')).toThrow(UnsupportedProtocolError);
  });

  it('blocks chrome:', () => {
    expect(() => validateProtocol('chrome://settings')).toThrow(UnsupportedProtocolError);
  });

  it('blocks ftp:', () => {
    expect(() => validateProtocol('ftp://files.example.com')).toThrow(UnsupportedProtocolError);
  });
});

describe('isSafeRedirectTarget', () => {
  it('returns true for normal HTTPS URLs', () => {
    expect(isSafeRedirectTarget('https://example.com/page')).toBe(true);
  });

  it('returns false for javascript:', () => {
    expect(isSafeRedirectTarget('javascript:alert(1)')).toBe(false);
  });

  it('returns false for local URLs', () => {
    expect(isSafeRedirectTarget('http://127.0.0.1/')).toBe(false);
    expect(isSafeRedirectTarget('http://metadata.google.internal/')).toBe(false);
  });

  it('returns false for data:', () => {
    expect(isSafeRedirectTarget('data:text/html,test')).toBe(false);
  });
});
