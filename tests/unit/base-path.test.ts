import { describe, expect, it } from 'vitest';
import { resolveBasePath } from '../../config/base-path';

describe('Pages base path', () => {
  it.each([
    [undefined, undefined, '/'],
    [undefined, 'user/PulseLite', '/PulseLite/'],
    [undefined, 'user/user.github.io', '/'],
    ['/', 'user/PulseLite', '/'],
    ['/music/', 'user/PulseLite', '/music/'],
  ])('resolves %s with repository %s to %s', (path, repository, expected) => {
    expect(resolveBasePath(path, repository)).toBe(expected);
  });

  it.each([
    'PulseLite',
    '/PulseLite',
    '//example.com/',
    '/../',
    'https://example.com/',
  ])('rejects invalid path %s', (path) =>
    expect(() => resolveBasePath(path, undefined)).toThrow(
      'PULSELITE_BASE_PATH',
    ),
  );
});
