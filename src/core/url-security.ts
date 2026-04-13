import { UnsupportedProtocolError } from './errors';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

const LOCAL_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
]);

const METADATA_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
]);

/**
 * Check if a URL points to a local/private/metadata address.
 * Ported from Unalix's URL.islocal().
 */
export function isLocalUrl(urlStr: string): boolean {
  let hostname: string;
  try {
    const parsed = new URL(urlStr);
    hostname = parsed.hostname.toLowerCase();
  } catch {
    return false;
  }

  if (LOCAL_HOSTNAMES.has(hostname) || METADATA_HOSTNAMES.has(hostname)) {
    return true;
  }

  if (hostname.endsWith('.internal')) {
    return true;
  }

  // Check IPv4 private ranges (standard dotted-decimal)
  if (isPrivateIPv4(hostname)) {
    return true;
  }

  // Check non-standard IP representations: decimal, hex, octal, IPv4-mapped IPv6
  if (isNonStandardPrivateIP(hostname)) {
    return true;
  }

  // Check IPv6 loopback/private
  if (isPrivateIPv6(hostname)) {
    return true;
  }

  return false;
}

function isPrivateIPv4(hostname: string): boolean {
  const parts = hostname.split('.');
  if (parts.length !== 4) return false;

  const nums = parts.map(Number);
  if (nums.some((n) => isNaN(n) || n < 0 || n > 255)) return false;

  const [a, b] = nums;

  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 10.0.0.0/8
  if (a === 10) return true;
  // 172.16.0.0/12
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16
  if (a === 192 && b === 168) return true;
  // 0.0.0.0
  if (a === 0 && b === 0 && nums[2] === 0 && nums[3] === 0) return true;
  // 169.254.0.0/16 (link-local)
  if (a === 169 && b === 254) return true;

  return false;
}

/**
 * Detect non-standard IP representations that bypass dotted-decimal checks.
 * Handles: decimal (2130706433), hex (0x7f000001), octal (0177.0.0.1),
 * and IPv4-mapped IPv6 (::ffff:127.0.0.1).
 */
function isNonStandardPrivateIP(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, '');

  // Decimal integer IP (e.g., 2130706433 = 127.0.0.1)
  if (/^\d{1,10}$/.test(h)) {
    const num = parseInt(h, 10);
    if (isNaN(num) || num < 0 || num > 0xFFFFFFFF) return false;
    const a = (num >>> 24) & 0xFF;
    const b = (num >>> 16) & 0xFF;
    return isPrivateIPv4(`${a}.${b}.${(num >>> 8) & 0xFF}.${num & 0xFF}`);
  }

  // Hex IP (e.g., 0x7f000001)
  if (/^0x[0-9a-fA-F]{1,8}$/i.test(h)) {
    const num = parseInt(h, 16);
    const a = (num >>> 24) & 0xFF;
    const b = (num >>> 16) & 0xFF;
    return isPrivateIPv4(`${a}.${b}.${(num >>> 8) & 0xFF}.${num & 0xFF}`);
  }

  // Octal IP (e.g., 0177.0.0.01)
  if (/^0\d/.test(h) && h.includes('.')) {
    const parts = h.split('.');
    if (parts.length === 4) {
      const nums = parts.map((p) => parseInt(p, 8));
      if (nums.every((n) => !isNaN(n) && n >= 0 && n <= 255)) {
        return isPrivateIPv4(nums.join('.'));
      }
    }
  }

  // IPv4-mapped IPv6 (e.g., ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (h.toLowerCase().startsWith('::ffff:')) {
    const mapped = h.slice(7);
    if (mapped.includes('.')) {
      return isPrivateIPv4(mapped);
    }
    // Hex form: ::ffff:7f00:0001
    const hexParts = mapped.split(':');
    if (hexParts.length === 2) {
      const high = parseInt(hexParts[0]!, 16);
      const low = parseInt(hexParts[1]!, 16);
      if (!isNaN(high) && !isNaN(low)) {
        const a = (high >>> 8) & 0xFF;
        const b = high & 0xFF;
        const c = (low >>> 8) & 0xFF;
        const d = low & 0xFF;
        return isPrivateIPv4(`${a}.${b}.${c}.${d}`);
      }
    }
  }

  return false;
}

function isPrivateIPv6(hostname: string): boolean {
  // Strip brackets if present
  const addr = hostname.replace(/^\[|\]$/g, '').toLowerCase();

  if (!addr.includes(':')) return false;

  // Loopback
  if (addr === '::1' || addr === '0:0:0:0:0:0:0:1') return true;
  // Unspecified
  if (addr === '::' || addr === '0:0:0:0:0:0:0:0') return true;
  // Link-local (fe80::/10)
  if (addr.startsWith('fe8') || addr.startsWith('fe9') || addr.startsWith('fea') || addr.startsWith('feb')) return true;
  // Unique local (fc00::/7)
  if (addr.startsWith('fc') || addr.startsWith('fd')) return true;

  return false;
}

/**
 * Validate that a URL uses an allowed protocol.
 * Throws UnsupportedProtocolError for javascript:, data:, file:, chrome:, about:, etc.
 */
export function validateProtocol(urlStr: string): void {
  let protocol: string;
  try {
    const parsed = new URL(urlStr);
    protocol = parsed.protocol;
  } catch {
    // If URL can't parse, check for dangerous schemes manually
    const lower = urlStr.toLowerCase().trim();
    if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('file:')) {
      throw new UnsupportedProtocolError(urlStr, lower.split(':')[0]!);
    }
    return; // Let other validation catch malformed URLs
  }

  if (!ALLOWED_PROTOCOLS.has(protocol)) {
    throw new UnsupportedProtocolError(urlStr, protocol);
  }
}

/**
 * Combined check: validates protocol and rejects local URLs.
 * Returns true if the URL is safe to follow.
 */
export function isSafeRedirectTarget(urlStr: string): boolean {
  try {
    validateProtocol(urlStr);
  } catch {
    return false;
  }
  return !isLocalUrl(urlStr);
}
