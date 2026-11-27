# Day 16 — Harden and Prove evidence

## Repository and commits

- Repository: <https://github.com/nanthaa-dev/pluginhive_training_session>
- Branch: `day_15_authdetails`
- Assessment tag: `day-16-assessment` (created locally; not pushed)
- Input validation: `47f1d5b669600a06381951a6a143dee94e86a652`
- Secrets/configuration: `0ca0b9bf220250ae0d0658d57b2a32060fe0291a`
- Outbound URL: `642f05e8b9c0012ca92827c7550f6be477709d5d`

## Red/green evidence

| Area | Test | Red observation | Green observation | Fix commit |
|---|---|---|---|---|
| Input validation | `rejects idempotency keys longer than 128 characters` | Before fix: got `201`, expected `400`. Removing the protection again reproduced `201` vs `400`. | With fix: request returns `400`. | `47f1d5b669600a06381951a6a143dee94e86a652` |
| Secrets/configuration | `ignores environment-specific secret files but tracks the example template` | Before fix: `.env.production` was not ignored. | With fix: `.env.production` is ignored and `.env.example` remains trackable. | `0ca0b9bf220250ae0d0658d57b2a32060fe0291a` |
| Outbound URL | `does not forward the carrier token across an HTTP redirect` | Before fix: redirect was followed; removing the protection reproduced `X-Token` at the second origin (`true`, expected `false`). | With fix: redirect is rejected and second origin receives no token. | `642f05e8b9c0012ca92827c7550f6be477709d5d` |

Two protections were removed one at a time for mutation checks, and their
committed source files were restored with `git checkout -- <file>`. Both
associated tests failed while the protection was absent.

## Final automated checks

Command:

```bash
npm run check
```

Expected final output: API test suite passes; TypeScript build passes; web tests
pass.

Actual final result: **41 API tests passed, 0 failed**; TypeScript build passed;
**1 web test file passed, 8 tests passed**.

## Secret scanner

Gitleaks scanned a temporary copy of tracked and non-ignored working-tree files
with `--no-git --redact`. The preparation step explicitly excludes `.env` and
`.env.*` files (except the tracked `.env.example` template) without opening
them. The repository `.env` files remain ignored.

The final scanner output is recorded after the final run.

Actual final result: Gitleaks `8.16.0-1ubuntu0.24.04.3` scanned **116 filtered
files** and reported **no leaks found**. `.env` files were not read or copied
into the scan tree; ignored environment files were excluded by Git's
`--exclude-standard` input and by the explicit environment-file filter.

The scanner package was unpacked under `/tmp` because system installation was
not permitted. No scanner dependency or binary was added to the repository.
