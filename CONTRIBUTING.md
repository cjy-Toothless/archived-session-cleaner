# Contributing to Archived Session Cleaner

Thanks for helping improve the plugin. Bug reports, compatibility checks, documentation fixes, and focused pull requests are welcome. You can contribute in English or Simplified Chinese.

## Before you start

- Never reproduce a bug on a real archived session. Use the disposable fixtures in `test/` or a dedicated throwaway session that contains no important data.
- Do not post real session logs, conversation titles, tokens, keys, or private filesystem paths in an issue or pull request. Redact them first; synthetic IDs are preferred.
- Report security problems privately as described in [SECURITY.md](SECURITY.md), not in a public issue.
- For a compatibility update, first confirm the behavior against the installed DSH sources for the target release. DSH internals used by resident eviction are version-specific and the plugin deliberately fails closed.

## Development setup

Requirements: Node.js 24 or newer, Git, and a POSIX-style shell or PowerShell. There are no third-party runtime or development dependencies.

```powershell
git clone https://github.com/cjy-Toothless/archived-session-cleaner.git
cd archived-session-cleaner
npm test
```

There is no `npm install`, transpile, or runtime build step. DSH loads the entry files directly.

- `npm test` runs the isolated Node test suite. It creates temporary fixtures in `DataCache/archived-session-cleaner-tests/` beside the repository and removes them afterwards.
- `npm run test:real` runs the optional maintenance test against a real installed DSH `0.3.0-rc.4` JSONL backend. Run it from a DSH-launched shell with `DSH_NODE_EXECUTABLE` and `DSH_INSTALL_DIR` available; the launcher sets `ELECTRON_RUN_AS_NODE=1` and exits with code 2 if the executable is missing. It uses disposable fixtures in a unique per-run directory and never opens real archived sessions.
- `npm run build:release` produces the installable `dist/archived-session-cleaner-1.0.3.zip` and `dist/SHA256SUMS.txt`. The builder reads the `files` allowlist in `package.json` and uses only Node built-ins.

Do not commit `dist/`, `DataCache/`, temporary artifacts, logs, or generated checksums. Release assets are uploaded to GitHub Releases.

## Making changes

- Keep the deletion boundary in `src/cleaner.js`: release an idle resident → durable body-free journal → quarantine → membership cleanup → physical deletion → clear journal. Changes to ordering need explicit failure-mode tests.
- Keep deletion explicit and narrow. Do not add background cleanup, bulk operations, model-facing delete tools, or deletion eligibility that bypasses archived/idle checks.
- Keep owner-only RPC authorization, request shape validation, and path derivation from DSH persistence. Never accept arbitrary filesystem paths from a request or log conversation bodies.
- Treat the resident adapter as fail-closed. Only `src/resident.js` may read DSH's non-public Cordis/AgentLoop lifecycle label, and ambiguous or missing labels must never be guessed.
- Keep the browser half inside the DSH module loader and Client Slot APIs. Use DSH theme tokens and component-scoped styles; do not scan or mutate host DOM.
- Add or update tests for behavior changes. A DSH version change also requires a verified `engines.dsh` update, compatibility notes, README changes, and a changelog entry; do not broaden compatibility without evidence.
- Keep new text UTF-8 without BOM and LF line endings. Update `README.md`, `README.en.md`, and `CHANGELOG.md` when user-visible behavior or requirements change.

## Pull requests

Before opening a pull request:

1. Run `npm test` and confirm all tests pass.
2. If you changed packaging or release files, run `npm run build:release` and verify the generated archive contents.
3. If you changed DSH integration behavior, also run `npm run test:real` in a compatible DSH environment and describe the live checks you performed. Clearly mark anything you could not verify.
4. Keep the pull request focused. Describe the user-visible effect, failure modes considered, tests run, and any compatibility impact.

By contributing, you agree that your contributions are licensed under this repository's [MIT License](LICENSE).
