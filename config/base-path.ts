export const projectPath = '/RaagOne/';

// Local release previews mirror the project path. Forks use their own slug in CI.
export function resolvePagesPath(
  configuredPath: string | undefined,
  repository: string | undefined,
) {
  return resolveBasePath(
    configuredPath?.trim() || (repository ? undefined : projectPath),
    repository,
  );
}

export function resolveBasePath(
  configuredPath: string | undefined,
  repository: string | undefined,
): string {
  const [owner, repositoryName] = repository?.split('/') ?? [];
  const defaultPath =
    !repositoryName ||
    repositoryName.toLowerCase() === owner?.toLowerCase() + '.github.io'
      ? '/'
      : `/${repositoryName}/`;
  const path = configuredPath?.trim() || defaultPath;

  if (!/^\/(?:[\w-][\w.-]*\/)*$/.test(path)) {
    throw new Error(
      'PULSELITE_BASE_PATH must be / or a path such as /RaagOne/.',
    );
  }

  return path;
}
