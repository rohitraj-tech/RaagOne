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
    [undefined, 'user/RaagOne', '/RaagOne/'],
    [undefined, 'user/user.github.io', '/'],
    [undefined, 'User/user.github.io', '/'],
    [undefined, 'user/music.github.io', '/music.github.io/'],
    [undefined, 'user/RaagOne', '/RaagOne/'],
    ['/', 'user/RaagOne', '/'],
    ['/music/', 'user/RaagOne', '/music/'],
  ])('resolves %s with repository %s to %s', (path, repository, expected) => {
    expect(resolveBasePath(path, repository)).toBe(expected);
  });

  it.each([
    'RaagOne',
    '/RaagOne',
    '//example.com/',
    '/../',
    'https://example.com/',
  ])('rejects invalid path %s', (path) =>
    expect(() => resolveBasePath(path, undefined)).toThrow('RAAGONE_BASE_PATH'),
  );
});
