# Archived Session Cleaner

[English](README.en.md) | [简体中文](README.md)

[![Latest release](https://img.shields.io/github/v/release/cjy-Toothless/archived-session-cleaner?style=flat-square)](https://github.com/cjy-Toothless/archived-session-cleaner/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/cjy-Toothless/archived-session-cleaner/ci.yml?branch=main&style=flat-square)](https://github.com/cjy-Toothless/archived-session-cleaner/actions/workflows/ci.yml)
[![DSH compatibility](https://img.shields.io/badge/DSH-0.3.0--rc.4-4D6BFE?style=flat-square)](https://github.com/deepseek-ai/deepseek-harness)
[![License: MIT](https://img.shields.io/github/license/cjy-Toothless/archived-session-cleaner?style=flat-square)](LICENSE)

![Archived Session Cleaner icon](icon.svg)

A local plugin for DeepSeek Harness (DSH) that permanently deletes **one archived session at a time**. Archiving hides a session from the usual lists but leaves its JSONL log on disk. This plugin lets you confirm a target and remove that session's history and its membership in workspace, archived, and pinned lists.

> [!WARNING]
> Deletion is **irreversible from DSH**. Every operation requires explicit confirmation; the plugin never cleans up automatically and does not give models a deletion tool.

> [!NOTE]
> This is a community open-source plugin, not a DeepSeek official release or an endorsed product. Get it only from this repository's [Releases](https://github.com/cjy-Toothless/archived-session-cleaner/releases) or source. Do not install the unrelated package with a similar name from npm.

## Features

- **One session at a time**: choose **Delete permanently…** from an archived session's More menu. The plugin checks the real state first, then shows the target and warnings for confirmation.
- **Narrow deletion scope**: remove only the target's JSONL log directory and its workspace, archived, and pinned membership. There is no bulk mode.
- **Real-state checks**: deletion is allowed only while the session is still archived and has no running work. Busy or restored sessions are refused.
- **Resident-session handling**: releases an idle resident session through the pinned DSH lifecycle before touching its files, avoiding stale writers and ghost “Ungrouped” rows.
- **Crash-resumable progress**: a body-free operation journal records each phase. After a window close, disconnect, or partial failure, the next load can continue a deletion that you already confirmed.
- **Offline, no third-party runtime dependencies**: the Host uses Node built-ins only; the browser half uses React and UI services supplied by DSH.
- **English and Chinese resources with theme-aware styling**: localized copy and the client state machine are covered by automated tests.

## Compatibility

| Item | Requirement |
| --- | --- |
| DeepSeek Harness | **Exactly `0.3.0-rc.4`**. The manifest refuses other versions; do not assume forward or backward compatibility. |
| Session storage | DSH's **JSONL backend**, with zstd-compressed or uncompressed logs. SQLite is explicitly refused. |
| Tested environment | DSH Desktop `0.3.0-rc.4` on Windows x64; the Chinese, dark-theme UI completed the real deletion flow. |
| Not yet validated | Linux, macOS, standalone Web/Headless deployments, other DSH versions, and live English/light-theme checks. |

The current release is **`1.0.3`**. Resident eviction depends on non-public DSH lifecycle behavior, so `engines.dsh` pins this exact version. Check compatibility before upgrading DSH.

## Quick start

### Install from a GitHub Release (recommended)

1. Open the [latest Release](https://github.com/cjy-Toothless/archived-session-cleaner/releases/latest) and download `archived-session-cleaner-1.0.3.zip` and `SHA256SUMS.txt` into the same directory.
2. Verify the download. From that directory in PowerShell, run:

   ```powershell
   $archive = '.\archived-session-cleaner-1.0.3.zip'
   $expected = ((Get-Content .\SHA256SUMS.txt -Raw).Trim() -split '\s+')[0]
   (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -eq $expected
   ```

   Expect `True`. A terminal with GNU `sha256sum` (for example Git Bash) can instead run `sha256sum -c SHA256SUMS.txt`; expect `archived-session-cleaner-1.0.3.zip: OK`.

3. Extract the archive into a **stable directory that you will not move or clean up**, for example `D:\dsh-plugins`:

   ```powershell
   Expand-Archive -LiteralPath .\archived-session-cleaner-1.0.3.zip -DestinationPath D:\dsh-plugins
   ```

   You should now have `D:\dsh-plugins\archived-session-cleaner-1.0.3\package.json`.

4. In DSH Desktop, open **Plugins → Add plugin** and select the extracted `archived-session-cleaner-1.0.3` folder. Confirm that **Archived session cleaner** is enabled.
5. If the menu is not visible yet, refresh the window or reopen a session. No build or `npm install` step is needed.

> [!IMPORTANT]
> DSH links a local installation to the directory you select. Keep that directory in place after installing; deleting or moving it as temporary data breaks the plugin entry.

### Install from source

```powershell
git clone https://github.com/cjy-Toothless/archived-session-cleaner.git
```

In DSH, use **Plugins → Add plugin** and select the cloned `archived-session-cleaner` folder. The checkout is already a loadable bundle and needs neither dependency installation nor a build step.

### Distribution notes

- This project is **not published to npm**. The unscoped `dsh-archived-session-cleaner` package on npm belongs to another project and is unrelated; do not try to obtain this plugin with `npm install`.
- The internal manifest name remains `@local/dsh-archived-session-cleaner` to stay compatible with existing local-link installations. It is not an official scoped package.
- GitHub's automatically generated `Source code (zip/tar.gz)` archives contain the complete source, tests, and release tooling. The attached `archived-session-cleaner-1.0.3.zip` is the installable runtime bundle with documentation only.

## Usage

1. Locate the target in DSH's sidebar session list and **archive** it first.
2. Open that session's More menu (`…` or right click) and choose **Delete permanently…**.
3. Read the title, creation time, warnings, and deletion scope in the confirmation dialog. Continue only when it is the right session and the button says **Delete permanently**.
4. Wait for the result. On success the row disappears and the session can no longer be opened, restored, or found in search. On failure the dialog stays open with a reason; safely retry errors that offer **Retry**.

The plugin acts only after an explicit user action. It never deletes in the background and registers no model-facing deletion tool.

## Deletion scope and data safety

A successful deletion removes only:

- the target session's JSONL log directory under the current DSH configuration;
- that session's membership in the workspace list, archived set, and pinned set.

It does **not** delete:

- project directories, Git worktrees, attachments, or exported files;
- forks, child sessions, or any other session;
- records in external systems, backups, filesystem snapshots, or remnants on storage media.

This is permanent deletion at the DSH logic and file level, **not a secure erase**. The SQLite FTS search index is derived data and drops missing sources on a later search observation. Unreachable secondary records such as projection-cache entries may remain temporarily, but they do not revive a session. Manage project directories and worktrees with their own tools.

## How it works

- **Eligibility**: the target must still be explicitly archived and have no active work. Busy sessions are refused; the plugin never force-stops work to make a session deletable.
- **Resident sessions**: a recently archived session may still be in DSH's in-memory session tables. The plugin first uses the pinned version's own lifecycle to wait for idle, close log writers, and evict it from the Agent/Session registries, then rereads the real state. If the unique supported lifecycle label is absent, it fails closed: resident sessions are refused, while non-resident cold sessions may continue.
- **Cold-session summaries**: old archived sessions have no live Agent. After removing membership, the plugin emits DSH's `api-session/removed` so every connected UI discards its cached summary instead of leaving an “Ungrouped” ghost.
- **Durable progress**: each deletion writes a conversation-body-free operation journal, then moves the whole session directory into `.archived-session-cleaner/trash/` beside the JSONL root. The boundary is: release an idle resident → write the journal → quarantine → clean up membership → physically remove → clear the journal. The quarantine directory is not a recycle bin.
- **Data minimization**: the durable operation journal stores session and operation identifiers plus the storage information needed to locate or resume the target, never conversation bodies. RPC responses and errors use fixed public error codes and messages and do not return host absolute paths. Local diagnostic logs may inherit host error stacks containing local paths; redact them before sharing.

## Failure and recovery

Progress is persisted by phase, so a closed window, disconnected client, or partial failure can be resumed safely:

- **Failure before moving the directory**: the original log stays in place and the journal is rolled back.
- **Failure after moving the directory**: the session has already left the DSH storage root. The journal remains; deleting again or restarting the plugin continues the operation you already confirmed.
- **State changed during recovery**: if the session was unarchived, became active, or no longer matches the recorded location, the plugin removes the journal, preserves the source log and membership, and returns the reason. A skip is never reported as a successful deletion.
- **Both source and quarantine exist, or a log is corrupt**: the plugin refuses to guess, logs a warning, and preserves the evidence.
- **Physical-delete or metadata-update failure**: pending records remain and the operation can be retried. Success is reported only after the relevant cleanup is confirmed.

To inspect state manually, look for `.archived-session-cleaner/` under the parent of the current JSONL `root`. Close DSH and back up the whole directory before intervening. Do not manually delete operation journals while DSH is running.

## Known limitations

- This is not a bulk cleaner: each confirmation handles one session.
- Only the pinned version's JSONL backend is supported. SQLite segments are shared with forks and cannot use this deletion model; other storage layouts are explicitly refused.
- Revalidate after every DSH upgrade. Resident eviction depends on `0.3.0-rc.4` AgentLoop and Cordis internals that may change; this manifest accepts only `0.3.0-rc.4`.
- The workspace registry caches indexed session headers in memory. After files are deleted and membership removed, an edge case may require a DSH restart to clear that cached entry; do not archive or pin the old ID again in the meantime.
- On Windows, another process holding a file open blocks renaming or deletion. The journal stays pending for retry; the plugin does not force-overwrite the file.
- Live validation has covered only DSH Desktop on Windows so far. Other systems have no verification result yet.

## Development and testing

Requires Node.js 24 or newer. The Host uses Node built-ins only, and DSH supplies React to the browser half. There are no third-party runtime or development dependencies and no `npm install` step.

The commands below are for a source checkout only. The Release ZIP is an installable runtime bundle and does not contain `test/`, `scripts/`, or the files these development scripts need.

```powershell
npm test
npm run test:real
npm run build:release
```

- `npm test` uses disposable fixtures to cover deletion, refusal paths, directory-junction protection, concurrency, resident lifecycle eviction, metadata retry, physical-delete failure, crash recovery, corrupt-log quarantine, and the client state machine. It creates temporary data under `DataCache/archived-session-cleaner-tests/` beside the repository and cleans up afterwards. It never touches real archived sessions.
- `npm run test:real` is a maintainer test for a source checkout. It requires an installed DSH `0.3.0-rc.4` and must run from a DSH-launched shell where `DSH_NODE_EXECUTABLE` and `DSH_INSTALL_DIR` are available. The launcher sets `ELECTRON_RUN_AS_NODE=1`; if `DSH_NODE_EXECUTABLE` is missing it exits with code 2. It uses DSH's real Electron Node to mount that installation's JSONL backend and verifies both zstd and uncompressed logs in a unique `archived-session-cleaner-real-*` directory owned by this run under `DataCache/` beside the repository: real reads, deletion, and unchanged neighbor bytes. Only the directory created by that run is removed afterwards, and real sessions are never used.
- `npm run build:release` builds the installable `dist/archived-session-cleaner-1.0.3.zip` and a standard `dist/SHA256SUMS.txt` from the `files` allowlist in `package.json`. It uses Node built-ins only. Rebuilding the same commit with the same `SOURCE_DATE_EPOCH` yields the same hash; the default timestamp is the `HEAD` commit time, and `SOURCE_DATE_EPOCH` can pin it explicitly.

See [CHANGELOG.md](CHANGELOG.md) for release history, compatibility, and verification results. Live UI acceptance is performed by maintainers on isolated, disposable test sessions; automated tests never operate on real archived sessions.

### Project layout

| Path | Purpose |
| --- | --- |
| `index.js` | Host entry: registers the owner-only `/archived-session-cleaner` RPC channel, startup recovery, and the coordinator. |
| `client.js` | Browser entry: registers the `sidebar.workspaces.session.menu.item` menu item and `shell.overlay` dialog, with Chinese/English copy and theme-aware styles. |
| `src/cleaner.js` | Serial deletion, resident eviction, quarantine, workspace/archive membership cleanup, crash recovery, and summary-invalidation notification. |
| `src/path-safety.js` | JSONL path encoding/layout validation, log record checks, and target directory constraints. |
| `src/journal.js` | Atomic operation journal inside the plugin state directory. |
| `src/resident.js` | The only adapter that reads DSH's non-public Cordis/AgentLoop lifecycle label. |
| `src/rpc.js` | Owner authorization and strict request-shape validation. |
| `scripts/build-release.mjs` | Deterministic ZIP and SHA-256 builder using only Node built-ins. |
| `scripts/real-backend-integration.mjs` | Optional isolated integration test against the real JSONL backend. |
| `test/` | Unit, integration, and client-state-machine tests on Node's built-in runner. |
| `locale/`, `icon.svg`, `cordis.patch.yml` | Localized display metadata, icon, and bundle insertion patch. |
| `dist/` | Locally generated release ZIP and checksum, excluded from Git; canonical copies are published on GitHub Releases. |

Contributions are welcome; read [CONTRIBUTING.md](CONTRIBUTING.md) first. Report security issues privately as described in [SECURITY.md](SECURITY.md). Never post real session logs, tokens, or private paths in a public issue.

## License

[MIT](LICENSE) © archived-session-cleaner contributors

[![powered by dsh](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
