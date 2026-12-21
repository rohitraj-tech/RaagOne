# GitHub Pages release and rollback

RaagOne is a noncommercial static demo. The current candidate is `v0.1.0-rc.8`. A local annotated tag identifies a candidate. Publishing the branch and tag, deploying Pages and announcing a GitHub Release are separate decisions. Obtain explicit approval before pushing and again before deploying.

## Repository setup

1. Confirm ownership of the destination repository and approval to publish its entire reachable history. Review contributor identities, artwork, the MIT license and third-party notices. Prefer a dedicated origin because browser storage is shared by applications on the same origin.
2. Select **Settings → Pages → Build and deployment → GitHub Actions**. Use the standard HTTPS GitHub Pages domain. See [GitHub's workflow guide](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
3. Keep default workflow permissions read-only. Require the **secrets** and **verify** checks on main after their first run. Protect version tags against unreviewed creation, movement and deletion. Restrict the **github-pages** environment to approved `v*` tags. Configure required reviewers and prevent self-review where supported. See [deployment environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).
4. Enable private security reporting, dependency alerts and secret protection where available. Confirm that GitHub Actions can run the pinned actions. Repository settings must be confirmed on GitHub independently of this checkout.

## Version and build

- For the next candidate, update the version with `npm version 0.1.0-rc.9 --no-git-tag-version --ignore-scripts` or the appropriate new version. Review both package files and the rendered application-version meta tag. Refresh notices on dependency changes. Update the changelog and README. Never move an existing release tag.
- Follow [the setup and verification guide](../README.md#verification). To reproduce a project build in PowerShell, set the repository slug for all commands below. Replace the example with the intended exact repository name.

```powershell
$env:GITHUB_REPOSITORY = 'example/RaagOne'
npm run build
npm run check:release
npm run test:pages
gitleaks dir --redact=100 dist
```

The default production base is `/RaagOne/` locally and for this example. An owner repository called `example.github.io` uses `/`. Clear any local `RAAGONE_BASE_PATH` override before reproducing CI. The application uses hash routes. The manifest ID, scope, start URL and worker registration must all match the same base. Custom domains require separate review of the live URL guard.

Only `dist/` can be packaged. The release guard checks tracked private-file patterns, package and tag versions, manifest scope, production CSP and an exact static file allowlist. It rejects links and unexpected files. When new assets or split chunks are intended, review the allowlist, Pages test and worker integrity coverage together. The test build `dist-e2e/` permits a loopback audio fixture and must never be published.

To refresh the README images, build locally, set `RAAGONE_SCREENSHOTS=1` and run `npm run test:pages -- screenshots.spec.ts`. Unset it afterwards. Inspect the two PNGs before staging them. The generator uses a fresh browser context with synthetic tones and fictional names.

## Approval and deployment

1. Check the reviewed commit, changelog, security reports and local test outcomes. Confirm a clean tree with `git status --short`. For a new version, create an annotated tag only after verification. Inspect the tag using `git show --no-patch v0.1.0-rc.8` for this candidate.
2. **Push approval** must identify the destination, branch, tag and commit. Check the remote first. Publish only the approved refs, without force or a blanket push of other tags. A main or tag push runs verification only.
3. Confirm successful checks and the exact remote tag target. Record the current live tag, commit, site URL and rollback candidate. For a first publication there may be no known-good version.
4. **Deployment approval** must identify the reviewed tag and Pages URL. Only then dispatch the CI workflow at that tag. The workflow must already exist on the default branch. Run the following command from a checkout linked to the approved repository.

```sh
gh workflow run ci.yml --ref v0.1.0-rc.8 -f confirm_tag=v0.1.0-rc.8
```

5. The manual run repeats checks, uploads the verified directory as a one-day Pages artifact and waits for configured environment protections. Only the deployment job has Pages write and OIDC permissions. It runs the pinned deploy action without checking out or executing repository code.
6. Confirm the read-only **smoke** job passed. It uses the returned project URL, verifies each file against the SHA-256 values from the build job, checks version and PWA scope, visits all nine views and reloads offline. This is a bounded functional check. Keep stress tests, benchmarks and audio fixtures on loopback.
7. Record the run URL, commit, tag and result. Test an installed client as well as a fresh profile. If **smoke** fails after publishing, the new site may already be live. Investigate before announcing a release.

## Rollback

The previous live tag is `v0.1.0-rc.7` at public commit `adb1f72`. RC8 adds YouTube playback and does not change the IndexedDB schema. Follow the checks below before any downgrade.

**RC7 recovery rule.** Exclude RC1 through RC6 as rollback targets. RC6 has [offline recovery and metadata retry defects](independent-audit-rc6.md). RC5 has [four data usage defects](independent-audit-rc5.md). RC4 has [stale playback decisions and retry defects](independent-audit-rc4.md). RC3 has [cross-tab playback and budget defects](independent-audit-rc3.md). RC1 cannot see the current library. RC2 can hide that library after an older installation creates its own database, and its reset can reveal the hidden data. See the [RC2 reproduction](release-audit-rc2.md). If no compatible build has been verified, ship a reviewed forward fix or obtain approval to unpublish. Do not force a downgrade or clear site storage to recover playback.

Close older tabs after updating. Earlier code can still use outdated queues and does not take the shared budget lock.

Rehearse the proposed target on one isolated origin using the current and earlier library names. Check both sets of recordings, downloaded copies, favorites, playlists, preferences and period totals before and after each worker change. With disposable data only, confirm reset clears both stores, survives an offline restart and leaves unrelated databases intact.

1. Stop further dispatches. Record the failing tag and workflow, affected scope, previous good tag and client symptoms. Follow the [incident playbook](incident-response.md) for suspected compromise. Preserve redacted evidence.
2. Inspect the previous tag's workflow, lockfile, service worker and IndexedDB schema against the live version. A database upgraded by newer code can reject an older client. Never delete user storage to force a downgrade. Use a forward fix with a new tag if the older code lacks a safe workflow or schema compatibility.
3. With explicit rollback deployment approval, dispatch the same workflow on the previous verified tag with its matching confirmation. It rebuilds from that tag and repeats current advisory checks. If a security gate fails, prepare a reviewed forward fix. Keep all existing tags immutable.
4. If there is no safe previous release, request maintainer approval to unpublish the affected site if necessary. Prepare a corrected candidate. Unpublishing cannot recall copies already installed offline.
5. Confirm the recovered version, hashes, routes, worker scope and offline reload. On existing installations, use **Settings → Check for app updates**, then **Update app** when available. Verify a saved playlist and authorized test download survive. Some offline clients will continue running the previous worker until they reconnect.
6. Document impact, time to recovery, remaining affected clients and a regression test. Reopen deployment only after the owner reviews the outcome.
