/** Resolve only backend-owned JSONL locations and confine quarantine paths to plugin state. */

import { lstat, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { CleanupError } from './errors.js'
import { MAX_SESSION_ID_LENGTH, STATE_DIRECTORY_NAME } from './constants.js'

const LOG_FILE_PATTERN = /^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/

/**
 * Mirror the JSONL backend's injective path escaping for session ids.
 * @param {string} raw source segment.
 * @returns {string} a single safe path segment.
 */
export function encodeSegment(raw) {
  if (raw.length === 0) throw new Error('cannot encode an empty path segment')
  if (raw === '.') return '~002E'
  if (raw === '..') return '~002E~002E'
  let out = ''
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    const ch = String.fromCharCode(code)
    if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) out += ch
    else out += '~' + code.toString(16).toUpperCase().padStart(4, '0')
  }
  return out
}
/**
 * Mirror the JSONL backend's readable project directory key.
 * @param {string} cwd recorded session working directory.
 * @returns {string} the project directory basename owned by this backend.
 */
export function projectKey(cwd) {
  if (cwd.length === 0) throw new Error('cannot encode an empty project path')
  let readable = ''
  let separatorRun = false
  for (let i = 0; i < cwd.length; i++) {
    const code = cwd.charCodeAt(i)
    const ch = String.fromCharCode(code)
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-'
      separatorRun = true
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch
      separatorRun = false
    } else {
      readable += '~' + code.toString(16).toUpperCase().padStart(4, '0')
      separatorRun = false
    }
  }
  const slug = readable.replace(/^-+/, '') || 'root'
  return `--${slug.slice(0, 251)}--`
}

/**
 * Reject malformed RPC ids before they reach a lookup or are written to a journal.
 * @param {unknown} value untrusted payload member.
 * @returns {string} the validated id.
 */
export function validateSessionId(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_SESSION_ID_LENGTH
    || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new CleanupError('invalid-request', 'sessionId must be a short non-empty string without control characters')
  }
  return value
}

/**
 * @param {string} left first absolute path.
 * @param {string} right second absolute path.
 * @returns {boolean} whether both spellings identify the same canonical path.
 */
export function samePath(left, right) {
  const a = resolve(left)
  const b = resolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

/** @param {string} candidate absolute path. @param {string} parent absolute parent. */
function isStrictChild(candidate, parent) {
  const normalizedCandidate = resolve(candidate)
  const normalizedParent = resolve(parent)
  const prefix = normalizedParent.endsWith('\\') || normalizedParent.endsWith('/')
    ? normalizedParent : normalizedParent + (normalizedParent.includes('\\') ? '\\' : '/')
  return process.platform === 'win32'
    ? normalizedCandidate.toLowerCase().startsWith(prefix.toLowerCase())
    : normalizedCandidate.startsWith(prefix)
}

/**
 * Resolve the canonical sessions root exposed by the active JSONL backend.
 * @param {{ config?: { root?: unknown } }} persistence mounted persistence service.
 * @returns {Promise<string>} canonical absolute root.
 */
export async function resolveRoot(persistence) {
  const configured = persistence?.config?.root
  if (typeof configured !== 'string' || configured.length === 0 || !isAbsolute(configured)) {
    throw new CleanupError('unsupported-storage', 'The mounted persistence backend does not expose a JSONL root')
  }
  try {
    return await realpath(resolve(configured))
  } catch (error) {
    throw new CleanupError('unsupported-storage', 'The configured JSONL root is not readable', { cause: error })
  }
}

/**
 * Compute the plugin-owned state paths adjacent to one canonical sessions root.
 * The state directory is deliberately outside the root so the backend never scans it.
 * @param {string} root canonical sessions root.
 */
export function statePathsForRoot(root) {
  const stateDir = join(dirname(root), STATE_DIRECTORY_NAME)
  return {
    root,
    stateDir,
    journalsDir: join(stateDir, 'journals'),
    trashDir: join(stateDir, 'trash'),
  }
}

/** @param {string} operationId validated UUID. @param {ReturnType<typeof statePathsForRoot>} paths root state. */
export function quarantineParentFor(paths, operationId) {
  return join(paths.trashDir, operationId)
}

/** @param {string} operationId validated UUID. @param {ReturnType<typeof statePathsForRoot>} paths root state. */
export function quarantinePayloadFor(paths, operationId) {
  return join(quarantineParentFor(paths, operationId), 'payload')
}

/**
 * Validate that a backend snapshot names a real, regular JSONL log in the
 * session's own non-symlink directory below this root. The returned directory is
 * the only path the cleaner will rename or remove.
 * @param {Record<string, any>} snapshot trusted sessionPersistence snapshot.
 * @param {string} sessionId requested session id.
 * @param {string} canonicalRoot canonical sessions root.
 */
export async function inspectTarget(snapshot, sessionId, canonicalRoot) {
  if (snapshot?.header?.id !== sessionId) {
    throw new CleanupError('state-changed', 'The persistence snapshot does not belong to the requested session')
  }
  if (snapshot.location === undefined) {
    throw new CleanupError('not-materialized')
  }
  if (snapshot.location.kind !== 'jsonl' || typeof snapshot.location.path !== 'string'
    || !isAbsolute(snapshot.location.path)) {
    throw new CleanupError('unsupported-storage', 'Only JSONL session locations can be removed')
  }
  const locationPath = resolve(snapshot.location.path)
  let fileInfo
  let canonicalFile
  try {
    fileInfo = await lstat(locationPath)
    canonicalFile = await realpath(locationPath)
  } catch (error) {
    throw new CleanupError('cleanup-failed', 'The persisted log could not be inspected', { cause: error, retryable: true })
  }
  if (!fileInfo.isFile() || fileInfo.isSymbolicLink() || !LOG_FILE_PATTERN.test(canonicalFile.split(/[\\/]/).at(-1) ?? '')) {
    throw new CleanupError('unsupported-storage', 'The persistence location is not a recognized JSONL generation file')
  }
  const sessionDir = dirname(canonicalFile)
  const projectDir = dirname(sessionDir)
  const root = dirname(projectDir)
  const sessionDirName = encodeSegment(sessionId)
  const projectDirName = snapshot.header.cwd === undefined ? '_no-cwd' : projectKey(snapshot.header.cwd)
  if (!samePath(root, canonicalRoot)) {
    throw new CleanupError('unsupported-storage', 'The log is outside the mounted JSONL root')
  }
  if ((sessionDir.split(/[\\/]/).at(-1) ?? '') !== sessionDirName
    || !samePath(projectDir, join(canonicalRoot, projectDirName))) {
    throw new CleanupError('unsupported-storage', 'The log directory layout does not match this session')
  }
  if (!isStrictChild(sessionDir, canonicalRoot) || !isStrictChild(projectDir, canonicalRoot)) {
    throw new CleanupError('unsupported-storage', 'The session directory escapes the mounted root')
  }
  let sessionInfo
  let projectInfo
  let realSessionDir
  let realProjectDir
  try {
    sessionInfo = await lstat(sessionDir)
    projectInfo = await lstat(projectDir)
    realSessionDir = await realpath(sessionDir)
    realProjectDir = await realpath(projectDir)
  } catch (error) {
    throw new CleanupError('cleanup-failed', 'The session directory could not be inspected', { cause: error, retryable: true })
  }
  if (!sessionInfo.isDirectory() || sessionInfo.isSymbolicLink()
    || !projectInfo.isDirectory() || projectInfo.isSymbolicLink()
    || !samePath(realSessionDir, sessionDir) || !samePath(realProjectDir, projectDir)) {
    throw new CleanupError('unsupported-storage', 'The session directory is redirected and cannot be removed safely')
  }
  if (samePath(sessionDir, canonicalRoot) || samePath(sessionDir, join(dirname(canonicalRoot), STATE_DIRECTORY_NAME))) {
    throw new CleanupError('unsupported-storage', 'The target is not a session-owned directory')
  }
  return {
    canonicalFile,
    sourceDir: sessionDir,
    root: canonicalRoot,
    projectDirName,
    sessionDirName,
  }
}

/**
 * Validate a durable journal record and recompute its source path from root and names.
 * @param {unknown} value parsed JSON.
 * @param {string} expectedRoot canonical sessions root.
 * @returns {null | { version: 1, opId: string, sessionId: string, root: string, projectDirName: string, sessionDirName: string, createdAt: number }}
 */
export function validateJournalRecord(value, expectedRoot) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const r = /** @type {Record<string, unknown>} */ (value)
  const keys = Object.keys(r).sort()
  if (keys.join(',') !== 'createdAt,opId,projectDirName,root,sessionDirName,sessionId,version') return null
  if (r.version !== 1 || typeof r.opId !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(r.opId)
    || typeof r.sessionId !== 'string' || r.sessionId.length === 0 || r.sessionId.length > MAX_SESSION_ID_LENGTH
    || /[\u0000-\u001f\u007f]/.test(r.sessionId)
    || typeof r.root !== 'string' || !isAbsolute(r.root) || !samePath(r.root, expectedRoot)
    || typeof r.projectDirName !== 'string' || !/^[A-Za-z0-9._~-]+$/.test(r.projectDirName)
    || r.projectDirName === '.' || r.projectDirName === '..'
    || r.sessionDirName !== encodeSegment(r.sessionId)
    || typeof r.createdAt !== 'number' || !Number.isFinite(r.createdAt) || r.createdAt < 0) return null
  return /** @type {any} */ ({
    version: 1,
    opId: r.opId,
    sessionId: r.sessionId,
    root: expectedRoot,
    projectDirName: r.projectDirName,
    sessionDirName: r.sessionDirName,
    createdAt: r.createdAt,
  })
}
