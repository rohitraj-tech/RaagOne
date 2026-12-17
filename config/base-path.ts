export function resolveBasePath(
  configuredPath: string | undefined,
  repository: string | undefined,
): string {
  const repositoryName = repository?.split('/')[1];
  const defaultPath =
    !repositoryName || repositoryName.endsWith('.github.io')
      ? '/'
      : `/${repositoryName}/`;
  const path = configuredPath?.trim() || defaultPath;

  if (!/^\/(?:[\w-][\w.-]*\/)*$/.test(path)) {
    throw new Error(
      'PULSELITE_BASE_PATH must be / or a path such as /PulseLite/.',
    );
  }

  return path;
}
