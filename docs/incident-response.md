# PulseLite incident response

Use the [private reporting process](../SECURITY.md) for suspected disclosures, unauthorized audio transfers, malicious updates, credential leaks and dependency incidents.

## Triage and preserve evidence

1. Assign a maintainer to coordinate the response and another reviewer when available. Record the report time in UTC, affected versions, origin, workflow run IDs, relevant commit and artifact digests, user impact and decisions in a restricted incident record.
2. Treat ongoing exposure of personal audio, active credentials, arbitrary script execution or compromised publishing as urgent. Pause affected releases and seek the repository owner's help immediately. Prioritize consent failures and repeatable data loss next. Review hardening gaps during normal maintenance. Reassess severity as evidence changes.
3. Preserve minimal redacted evidence before log removal. Never collect real user audio, raw IndexedDB exports, identifying paths, secrets or full traces in an issue. Reproduce in an isolated profile using synthetic files. Record confirmed facts and unknowns separately.

## Contain by incident type

| Event                              | Owner actions                                                                                                                                                                                                                                                                     |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Credential or workflow exposure    | Revoke and replace exposed credentials at the issuer. Review token use, repository permissions, workflow changes, runs, caches and artifacts. Remove sensitive logs after preserving restricted evidence. Coordinate any history rewrite separately with explicit owner approval. |
| Compromised dependency or CI       | Suspend affected workflows and publication. Identify the first affected lockfile, action SHA or binary digest. Quarantine affected builds. Restore reviewed pins, invalidate suspect caches and rebuild on a clean runner. Rotate credentials available to affected jobs.         |
| Malicious or broken service worker | Isolate the publishing path. Identify affected scopes and shell revisions. Recover a trusted build and worker at the same scope. Verify update behavior in a separate profile. A server rollback alone may leave installed clients offline with old code.                         |
| Source, consent or privacy failure | Stop affected transfers. Ask users to close affected tabs and avoid the suspect host. Determine whether requests, actual bytes or identifiers left the device. Identify the recipients and affected releases. Escalate notification decisions to the responsible operator.        |

## Recover and communicate

1. Add a regression test for the observed failure. Review the fix independently where possible. Run redacted scans, dependency checks, lint, type checks, unit and browser tests, then a clean production build. Verify the Pages path, worker scope, integrity failures, updates, offline startup and data retention.
2. Obtain explicit approval before pushing or deploying. Verify the published build and worker from a fresh profile and from the previous version. If clients cannot trust the running app, direct them to browser controls to unregister the affected worker and remove site data. Warn first about permanent loss of imported copies, playlists and other apps sharing the origin.
3. Agree on disclosure with the reporter. Publish affected versions, impact, recovery steps, fixed revision and known uncertainties through the verified project channel after authorization. Distinguish confirmed disclosure from possible exposure. A local-only player cannot remotely inventory or patch every device.
4. Close with a timeline, root cause, scope, outstanding risks, corrective actions and named owners. Recheck private reporting and repository protections before resuming normal releases.
