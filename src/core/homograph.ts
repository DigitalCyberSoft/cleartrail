import type { HomographResult, ConfusableChar } from './types';

/**
 * Cyrillic characters that look like Latin equivalents.
 */
const CYRILLIC_MAP: Record<string, string> = {
  '\u0430': 'a', // а
  '\u0435': 'e', // е
  '\u043E': 'o', // о
  '\u0440': 'p', // р
  '\u0441': 'c', // с
  '\u0443': 'y', // у
  '\u0445': 'x', // х
  '\u0456': 'i', // і
  '\u0458': 'j', // ј
  '\u0455': 's', // ѕ
  '\u0437': 'z', // з
  '\u043A': 'k', // к
  '\u043C': 'm', // м
  '\u043D': 'n', // н
};

/**
 * Greek characters that look like Latin equivalents.
 */
const GREEK_MAP: Record<string, string> = {
  '\u03BF': 'o', // ο
  '\u03B1': 'a', // α (close enough in some fonts)
  '\u03C1': 'p', // ρ
  '\u03BD': 'v', // ν
  '\u03C9': 'w', // ω
};

/**
 * Fullwidth characters that look like ASCII.
 */
const FULLWIDTH_MAP: Record<string, string> = {};

// Fullwidth digits 0-9
for (let i = 0; i <= 9; i++) {
  FULLWIDTH_MAP[String.fromCodePoint(0xFF10 + i)] = String(i);
}
// Fullwidth lowercase a-z
for (let i = 0; i < 26; i++) {
  FULLWIDTH_MAP[String.fromCodePoint(0xFF41 + i)] = String.fromCharCode(97 + i);
}

const ALL_CONFUSABLES: Record<string, { looksLike: string; script: string }> = {};
for (const [char, latin] of Object.entries(CYRILLIC_MAP)) {
  ALL_CONFUSABLES[char] = { looksLike: latin, script: 'Cyrillic' };
}
for (const [char, latin] of Object.entries(GREEK_MAP)) {
  ALL_CONFUSABLES[char] = { looksLike: latin, script: 'Greek' };
}
for (const [char, latin] of Object.entries(FULLWIDTH_MAP)) {
  ALL_CONFUSABLES[char] = { looksLike: latin, script: 'Fullwidth' };
}

const PROTECTED_DOMAINS = new Set([
  'google', 'facebook', 'amazon', 'apple', 'microsoft', 'paypal',
  'netflix', 'instagram', 'twitter', 'linkedin', 'github', 'dropbox',
  'aliexpress', 'alibaba', 'ebay', 'walmart', 'target', 'bestbuy',
  'whatsapp', 'telegram', 'discord', 'spotify', 'youtube', 'tiktok',
  'bank', 'chase', 'wellsfargo', 'bankofamerica', 'santander', 'bbva',
  'reddit', 'wikipedia', 'stackoverflow',
]);

/**
 * Detect IDN homograph attacks.
 * Returns null if the domain is safe, or a HomographResult if suspicious.
 */
export function detectHomograph(urlStr: string): HomographResult | null {
  let hostname: string;
  try {
    // Extract hostname before URL parsing to avoid punycode conversion
    let raw = urlStr.replace(/^https?:\/\//i, '');
    raw = raw.split('/')[0]!.split('?')[0]!.split('#')[0]!.split(':')[0]!;
    hostname = raw.toLowerCase();
  } catch {
    return null;
  }

  // Pure ASCII -- safe by definition
  if (/^[\x00-\x7F]*$/.test(hostname)) {
    return null;
  }

  // Find confusable characters
  const confusableChars: ConfusableChar[] = [];
  const normalized: string[] = [];

  for (let i = 0; i < hostname.length; i++) {
    const char = hostname[i]!;
    const info = ALL_CONFUSABLES[char];
    if (info) {
      confusableChars.push({
        position: i,
        char,
        looksLike: info.looksLike,
        script: info.script,
      });
      normalized.push(info.looksLike);
    } else {
      normalized.push(char);
    }
  }

  if (confusableChars.length === 0) {
    return null;
  }

  const normalizedStr = normalized.join('');

  // Check if the normalized domain matches a protected domain
  let target: string | null = null;
  for (const domain of PROTECTED_DOMAINS) {
    if (normalizedStr.includes(domain) && !hostname.includes(domain)) {
      target = domain;
      break;
    }
  }

  return {
    isSuspicious: true,
    domain: hostname,
    normalized: normalizedStr,
    target,
    confusableChars,
  };
}
