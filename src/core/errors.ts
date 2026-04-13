export class ClearTrailError extends Error {
  public readonly url: string;

  constructor(message: string, url: string = '') {
    super(message);
    this.name = 'ClearTrailError';
    this.url = url;
  }
}

export class InvalidUrlError extends ClearTrailError {
  constructor(url: string) {
    super(`Invalid URL: ${url}`, url);
    this.name = 'InvalidUrlError';
  }
}

export class UnsupportedProtocolError extends ClearTrailError {
  constructor(url: string, protocol: string) {
    super(`Unsupported protocol "${protocol}" in URL: ${url}`, url);
    this.name = 'UnsupportedProtocolError';
  }
}

export class RuleCompilationError extends ClearTrailError {
  constructor(message: string, public readonly pattern: string) {
    super(message);
    this.name = 'RuleCompilationError';
  }
}

export class ReDoSPatternError extends RuleCompilationError {
  constructor(pattern: string, limit: number) {
    super(
      `Pattern exceeds maximum allowed length of ${limit}: ${pattern.slice(0, 80)}...`,
      pattern
    );
    this.name = 'ReDoSPatternError';
  }
}

export class TooManyRedirectsError extends ClearTrailError {
  constructor(url: string, depth: number) {
    super(`Too many redirects (${depth}) resolving: ${url}`, url);
    this.name = 'TooManyRedirectsError';
  }
}
