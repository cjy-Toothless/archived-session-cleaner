# Security Policy

## Supported versions

| Version | Supported DSH release | Status |
| --- | --- | --- |
| `1.0.3` | `0.3.0-rc.4`, JSONL backend only | Security fixes accepted |
| Other versions or DSH releases | Not listed | Not supported until explicitly validated |

Archived Session Cleaner is a destructive local plugin. It is intended to delete only the explicitly confirmed archived session's JSONL directory and membership records, as described in the READMEs. Because it relies on non-public DSH lifecycle details, other DSH versions are refused rather than treated as compatible.

## Reporting a vulnerability

**Do not open a public issue for a security problem.** Use GitHub's private vulnerability reporting for this repository:

- Open the repository's **Security** tab and choose **Report a vulnerability**; or
- Go directly to the private advisory form: <https://github.com/cjy-Toothless/archived-session-cleaner/security/advisories/new>.

Include the affected plugin and DSH versions, operating system, impact, reproduction steps, and the smallest synthetic fixture that demonstrates the problem. Never include real archived-session logs, conversation content, API keys, tokens, cookies, or private paths. Replace them with disposable test data and synthetic IDs.

Reports are handled on a best-effort basis by the maintainers; there is no guaranteed response time or bug bounty. Please allow time for investigation and a coordinated fix before public disclosure. If you cannot access private reporting, open a minimal public issue that asks for a private contact channel **without disclosing exploit details or private data**.

## In scope

Examples of issues worth reporting privately:

- deletion of files, directories, sessions, forks, attachments, project files, or worktrees outside the documented confirmed target;
- bypassing archived/idle/eligibility checks, confirmation, or owner-only RPC authorization;
- path traversal, symbolic-link/junction escape, or unsafe recovery that can act on the wrong session;
- leaking conversation bodies, absolute paths, credentials, or other secrets through RPC responses, logs, or client errors;
- a confirmed regression that makes a successfully reported deletion revive a session or corrupt an unrelated session.

## Out of scope and expected behavior

- Permanent deletion that you explicitly confirmed within the documented scope is the product's purpose, not a vulnerability. Deletion is not a secure erase; backups, snapshots, filesystem remnants, and media recovery are outside the guarantee.
- Derived records such as projection-cache entries may remain temporarily when unreachable; they do not revive a session. The plugin deliberately does not edit the SQLite search index or projection-cache format.
- Refusing to delete a busy, active, unarchived, unsupported, corrupt, or ambiguous target is expected fail-closed behavior. Reports about compatibility with a new DSH release can be public once they contain no sensitive data.
- Reports about the unrelated package with a similar name on npm should go to that package's maintainers, not this repository.
