import { describe, expect, it } from 'vitest';
import { resolveBasePath, resolvePagesPath } from '../../config/base-path';

describe('Pages base path', () => {
  it('mirrors RaagOne for local release builds and follows renamed repositories', () => {
    expect(resolvePagesPath(undefined, undefined)).toBe('/RaagOne/');
    expect(resolvePagesPath(' ', 'user/new-name')).toBe('/new-name/');
    expect(resolvePagesPath('/', 'user/RaagOne')).toBe('/');
  });
  it.each([
    [undefined, undefined, '/'],
    [undefined, 'user/PulseLite', '/PulseLite/'],
    [undefined, 'user/user.github.io', '/'],
    [undefined, 'User/user.github.io', '/'],
    [undefined, 'user/music.github.io', '/music.github.io/'],
    [undefined, 'user/RaagOne', '/RaagOne/'],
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
