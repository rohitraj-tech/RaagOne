# RaagOne security

## Report a vulnerability privately

For the upstream repository, open **Security → Advisories → Report a vulnerability** if the maintainer has enabled [GitHub private reporting](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately). For a separately hosted copy, contact its operator through their published private channel.

If neither channel is available, open an issue asking only for a private security contact. Wait for a verified maintainer to provide one. Keep technical details, credentials and personal files out of public issues, pull requests and build logs.

Include the affected commit or version, browser and OS, observed behavior, expected behavior, impact, and minimal reproduction steps using your own synthetic fixtures. Redact filenames, host paths, tokens, screenshots and browser traces. Do not send a full library, database dump or real credentials. If a credential may have leaked, its owner should revoke it immediately.

The current development branch is the review target. There is no published support window or guaranteed response time. Maintainers should acknowledge privately, agree on a disclosure plan and follow the [incident playbook](docs/incident-response.md).

## Use RaagOne safely

- Choose a personal browser profile. Anyone with that profile, or script access to this origin, may access the library. RaagOne provides no account separation or application-level encryption.
- Use only music you own or have permission to play. Offline downloads require separate permission. Use direct, trusted HTTPS audio links without access tokens, including in the path. Remote hosts see network requests.
- Playlist JSON contains names, tags and file fingerprints. A title can be a filename. Inspect the export before sharing.
- **Settings → Clear downloaded audio** removes downloaded copies. **Settings → Reset local data** asks for confirmation and targets both current and earlier RaagOne databases and clears usage in connected tabs. If deletion fails or is blocked, treat the reset as incomplete. Close other RaagOne tabs, including older versions. Original files, exports, browser-managed caches and the installed app shell remain. Reset cannot guarantee forensic erasure.

## Verify changes

Use Node 24 and [Gitleaks](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1) on PATH. Run from a trusted checkout.

```sh
npm run security:secrets
npm run security:dependencies
npm ci --ignore-scripts
npm test
npm run test:e2e
```

Gitleaks checks reachable local Git history. For uncommitted source changes also run `gitleaks dir --redact=100 src`. Scan release output with `gitleaks dir --redact=100 dist` after building. Keep reports private. The dependency check verifies registry and digest declarations, then queries npm for known advisories including development dependencies. Moderate or higher advisories fail CI. Review all severities and investigate scanner failures. A clean result cannot establish absence of vulnerabilities.

CI scans pull requests, pushes to main, version tags and manual release runs. Only the gated Pages deployment job gets write access to Pages and an OIDC token. The production artifact is checked for unexpected files and scanned before upload. Weekly Dependabot configuration covers npm and GitHub Actions. Review scanner release hashes separately. Before publishing, verify repository reporting settings, required checks, protected branches, HTTPS and origin isolation against the [threat model and audit](docs/threat-model.md) and [release runbook](docs/release.md).
