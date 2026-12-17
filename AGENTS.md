# PulseLite Engineering Instructions

PulseLite is an original, open-source, low-data music player. Apply these rules as a Principal Software Engineer, Software Architect, and Security Engineer.

## Architecture and code quality

1. Follow a clean, modular architecture with clear responsibilities and boundaries.
2. Use TypeScript with strict type checking enabled.
3. Write readable, maintainable code.
4. Add meaningful comments that explain complex business logic and the reasons behind technical decisions.
5. Avoid unnecessary dependencies and abstractions. Reuse existing components and utilities when they meet the need.
6. Preserve existing functionality and contracts unless the approved phase explicitly changes them.

## Security, privacy, and audio sources

7. Build security into the design and implementation from the beginning.
8. Never expose secrets or private user data in code, logs, test fixtures, or generated output.
9. Use only audio sources the user owns or is explicitly authorized to use.
10. Never bypass DRM, extract restricted streams, or copy proprietary branding or assets.

## Testing and verification

11. Add relevant unit, integration, and end-to-end tests for the behavior in scope.
12. Handle errors and edge cases, and verify that changes avoid regressions.
13. Keep Git changes small and reviewable.
14. Never fabricate test or performance results. Report only what was actually run or measured.

## Scope and approvals

15. Read only files relevant to the approved phase to minimize token usage.
16. Explain complex implementation decisions clearly enough for a junior developer to maintain the product.
17. Obtain approval before pushing changes or deploying.

Work on one approved phase at a time. Wait for explicit approval of each development phase.

For every new task, recommend a model and reasoning effort before starting work. Wait for the user to select or confirm the model and give the start signal.
