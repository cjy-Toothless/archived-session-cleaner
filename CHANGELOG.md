# Changelog

All notable changes to Archived Session Cleaner are documented here. The project follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/). Release dates use the repository author's time zone (UTC+08:00).

## [Unreleased]

No unreleased changes.

## [1.0.3] - 2026-12-23

First public GitHub release. Runtime behavior is unchanged from the DSH `0.3.0-rc.4` adaptation verified on 2026-12-19; this release adds public documentation and reproducible distribution.

### Added

- Installable `archived-session-cleaner-1.0.3.zip` Release asset and `SHA256SUMS.txt`, built by `npm run build:release` from the manifest's runtime allowlist with no third-party build dependency.
- Complete Simplified Chinese and English READMEs with compatibility, installation, verification, usage, recovery, and limitations.
- Contribution guidelines, security policy, package repository metadata, and Windows CI for the Node test suite.

### Changed

- Pin `engines.dsh` to `0.3.0-rc.4` and require that exact DSH release; other versions are refused until explicitly validated.
- Exclude the generated `dist/` directory from Git; release archives are distributed through GitHub Releases.
- Document the actual data boundary: RPC responses do not expose host paths, the private recovery journal stores location metadata without conversation bodies, and raw local diagnostic stacks may contain local paths and require redaction before sharing.

### Fixed

- Make the optional real-backend integration own a unique per-run directory with `mkdtemp` and remove only that directory, instead of recursively deleting a shared path outside the repository.

### Verification

- Node test suite: **40 passed, 0 failed**.
- Real DSH `0.3.0-rc.4` JSONL backend: **2/2 PASS** for zstd and uncompressed logs; neighbor bytes unchanged and the target directory removed.
- Real DSH Desktop flow with disposable sessions: archive → **Delete permanently…** → state/title/warnings confirmation → permanent deletion → success toast and immediate list refresh, with no “Ungrouped” row.
- Release archive: extracted from the uploaded GitHub asset, matched `SHA256SUMS.txt`, and checked for the complete runtime allowlist and JavaScript syntax.

### Compatibility

- DeepSeek Harness `0.3.0-rc.4` only; JSONL backend only.
- Live desktop validation: DSH Desktop `0.3.0-rc.4`, Windows x64, Chinese dark-theme interface. Other platforms and themes remain unverified live.

## 1.0.2 - 2026-12-16

### Changed

- Adapt the bundle to DSH `0.3.0-rc.3`: update the version, exact `engines.dsh` declaration, compatibility adapter comment, documentation, and manifest regression tests.
- The bundled upgrade index contained no `v0.3.0-rc.3` migration entry; after checking the rc.3 Host, Client, JSONL, and Cordis implementations, runtime deletion behavior required no changes.
- Automated verification at the time: **40/40** Node tests and **2/2** real JSONL backend tests; live DSH verification covered resident-session release, deletion, and list refresh.

## 1.0.1 - 2026-12-15

### Fixed

- Remove the cached client summary after deleting a cold archived session by emitting DSH's `api-session/removed` once membership cleanup completes, instead of relying only on `session/disposed`. This prevents a deleted cold session from reappearing under “Ungrouped”.

## 1.0.0 - 2026-12-15

### Added

- Initial local DSH plugin for deleting individual archived JSONL sessions from the archived session's More menu.
- Preflight and confirmation UI, owner-only RPC channel, workspace/archive/pinned membership cleanup, resident-session release, body-free operation journal, quarantine, crash recovery, and refusal paths for busy, active, unsupported, corrupt, or ambiguous sessions.
- Chinese and English locale resources, theme-aware client styling, automated tests, and an opt-in integration test against DSH's real JSONL persistence backend.

[1.0.3]: https://github.com/cjy-Toothless/archived-session-cleaner/releases/tag/v1.0.3
