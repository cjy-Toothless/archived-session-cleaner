#!/usr/bin/env node
/** Build a deterministic, installable release ZIP from the manifest's files allowlist. */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(await readFile(join(projectRoot, 'package.json'), 'utf8'))
const UTF8_FLAG = 0x0800
const FILE_MODE = 0o100644

function fail(message) {
  throw new Error(`build-release: ${message}`)
}

function validateRelativePath(value) {
  if (typeof value !== 'string' || value.length === 0 || value.includes('\\') || value.startsWith('/')) {
    fail(`invalid manifest files entry: ${JSON.stringify(value)}`)
  }
  const segments = value.split('/')
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) {
    fail(`manifest files entry escapes the package: ${JSON.stringify(value)}`)
  }
  return value
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function globPattern(pattern) {
  const expression = pattern.split('/').map(segment =>
    segment.split('*').map(escapeRegExp).join('[^/]*'),
  ).join('/')
  return new RegExp(`^${expression}$`)
}

async function listFiles(relativePath) {
  const absolutePath = join(projectRoot, ...relativePath.split('/'))
  const info = await lstat(absolutePath)
  if (info.isSymbolicLink()) fail(`refusing symbolic link: ${relativePath}`)
  if (info.isFile()) return [relativePath]
  if (!info.isDirectory()) fail(`not a regular file or directory: ${relativePath}`)

  const entries = await readdir(absolutePath, { withFileTypes: true })
  entries.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0)
  const files = []
  for (const entry of entries) {
    const child = `${relativePath}/${entry.name}`
    if (entry.isSymbolicLink()) fail(`refusing symbolic link: ${child}`)
    const childInfo = await lstat(join(absolutePath, entry.name))
    if (childInfo.isSymbolicLink()) fail(`refusing symbolic link: ${child}`)
    if (childInfo.isDirectory()) files.push(...await listFiles(child))
    else if (childInfo.isFile()) files.push(child)
    else fail(`unsupported filesystem entry: ${child}`)
  }
  return files
}

if (typeof manifest.name !== 'string' || typeof manifest.version !== 'string') {
  fail('package.json must declare name and version')
}
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version)) {
  fail(`unsupported release version: ${manifest.version}`)
}
if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
  fail('package.json must declare a nonempty files allowlist')
}

const repository = manifest.repository?.url
if (typeof repository !== 'string') fail('package.json must declare repository.url')
let repositoryName
try {
  const parsed = new URL(repository.replace(/^git\+/, '').replace(/\.git$/, ''))
  repositoryName = parsed.pathname.split('/').filter(Boolean).pop()
} catch {
  fail('repository.url must be an HTTPS repository URL')
}
if (!repositoryName || !/^[a-z0-9][a-z0-9.-]*$/.test(repositoryName)) {
  fail('repository.url must end in a lowercase repository name')
}

const included = new Set()
for (const declared of manifest.files) {
  const pattern = validateRelativePath(declared)
  if (pattern.includes('*')) {
    const segments = pattern.split('/')
    const wildcardIndex = segments.findIndex(segment => segment.includes('*'))
    const prefix = segments.slice(0, wildcardIndex).join('/')
    if (!prefix) fail(`glob entries need a literal directory prefix: ${pattern}`)
    if (segments.slice(0, wildcardIndex).some(segment => segment.includes('*'))) {
      fail(`recursive wildcard paths are not supported: ${pattern}`)
    }
    const matcher = globPattern(pattern)
    const matches = (await listFiles(prefix)).filter(file => matcher.test(file))
    if (matches.length === 0) fail(`manifest files entry matched nothing: ${pattern}`)
    for (const match of matches) included.add(match)
  } else {
    for (const file of await listFiles(pattern)) included.add(file)
  }
}
included.add('package.json')

for (const required of ['README.md', 'LICENSE', 'index.js', 'client.js', 'cordis.patch.yml', 'icon.svg']) {
  if (!included.has(required)) fail(`release is missing ${required}; check package.json files`)
}
for (const [entry, target] of Object.entries(manifest.exports ?? {})) {
  if (typeof target !== 'string' || target.includes('*')) continue
  const relativeTarget = validateRelativePath(target.replace(/^\.\//, ''))
  if (!included.has(relativeTarget)) fail(`export ${entry} points outside the release: ${target}`)
}
const patchTarget = validateRelativePath(manifest.dsh?.bundle?.patch?.replace(/^\.\//, '') ?? '')
if (!included.has(patchTarget)) fail(`bundle patch is not included: ${patchTarget}`)

function sourceDateEpoch() {
  if (process.env.SOURCE_DATE_EPOCH !== undefined) {
    if (!/^\d+$/.test(process.env.SOURCE_DATE_EPOCH)) fail('SOURCE_DATE_EPOCH must be a non-negative integer')
    return Number(process.env.SOURCE_DATE_EPOCH)
  }
  try {
    const value = execFileSync('git', ['log', '-1', '--format=%ct'], {
      cwd: projectRoot,
      encoding: 'utf8',
    }).trim()
    if (!/^\d+$/.test(value)) fail('cannot read the latest Git commit timestamp')
    return Number(value)
  } catch (error) {
    if (error.message?.startsWith('build-release:')) throw error
    fail('cannot determine SOURCE_DATE_EPOCH; run from Git or set it explicitly')
  }
}

function zipDateTime(epochSeconds) {
  const date = new Date(epochSeconds * 1000)
  const year = date.getUTCFullYear()
  if (!Number.isFinite(epochSeconds) || year < 1980 || year > 2107) {
    fail('SOURCE_DATE_EPOCH is outside the ZIP timestamp range 1980-2107')
  }
  return {
    date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | Math.floor(date.getUTCSeconds() / 2),
  }
}

const crcTable = new Uint32Array(256)
for (let index = 0; index < crcTable.length; index += 1) {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  }
  crcTable[index] = value >>> 0
}

function crc32(bytes) {
  let value = 0xffffffff
  for (const byte of bytes) value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8)
  return (value ^ 0xffffffff) >>> 0
}

const epoch = sourceDateEpoch()
const { date: dosDate, time: dosTime } = zipDateTime(epoch)
const archiveRoot = `${repositoryName}-${manifest.version}`
const archiveName = `${repositoryName}-${manifest.version}.zip`
const paths = [...included].sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
if (paths.length > 0xffff) fail('too many entries for a classic ZIP archive')

const localParts = []
const centralParts = []
let localOffset = 0
for (const relativePath of paths) {
  if (relativePath.startsWith('.git/') || relativePath === '.git') fail(`refusing repository metadata: ${relativePath}`)
  const bytes = await readFile(join(projectRoot, ...relativePath.split('/')))
  if (bytes.length > 0xfffffffe) fail(`file is too large for a classic ZIP archive: ${relativePath}`)
  const compressed = deflateRawSync(bytes, { level: 9 })
  const useDeflate = compressed.length < bytes.length
  const method = useDeflate ? 8 : 0
  const payload = useDeflate ? compressed : bytes
  const name = Buffer.from(`${archiveRoot}/${relativePath}`, 'utf8')
  const checksum = crc32(bytes)
  if (name.length > 0xffff) fail(`ZIP entry name is too long: ${relativePath}`)

  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(UTF8_FLAG, 6)
  local.writeUInt16LE(method, 8)
  local.writeUInt16LE(dosTime, 10)
  local.writeUInt16LE(dosDate, 12)
  local.writeUInt32LE(checksum, 14)
  local.writeUInt32LE(payload.length, 18)
  local.writeUInt32LE(bytes.length, 22)
  local.writeUInt16LE(name.length, 26)
  local.writeUInt16LE(0, 28)
  localParts.push(local, name, payload)

  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE((3 << 8) | 20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(UTF8_FLAG, 8)
  central.writeUInt16LE(method, 10)
  central.writeUInt16LE(dosTime, 12)
  central.writeUInt16LE(dosDate, 14)
  central.writeUInt32LE(checksum, 16)
  central.writeUInt32LE(payload.length, 20)
  central.writeUInt32LE(bytes.length, 24)
  central.writeUInt16LE(name.length, 28)
  central.writeUInt16LE(0, 30)
  central.writeUInt16LE(0, 32)
  central.writeUInt16LE(0, 34)
  central.writeUInt16LE(0, 36)
  central.writeUInt32LE((FILE_MODE << 16) >>> 0, 38)
  central.writeUInt32LE(localOffset, 42)
  centralParts.push(central, name)

  localOffset += local.length + name.length + payload.length
  if (localOffset > 0xfffffffe) fail('release archive exceeds the classic ZIP size limit')
}

const centralDirectory = Buffer.concat(centralParts)
const end = Buffer.alloc(22)
end.writeUInt32LE(0x06054b50, 0)
end.writeUInt16LE(0, 4)
end.writeUInt16LE(0, 6)
end.writeUInt16LE(paths.length, 8)
end.writeUInt16LE(paths.length, 10)
end.writeUInt32LE(centralDirectory.length, 12)
end.writeUInt32LE(localOffset, 16)
end.writeUInt16LE(0, 20)
const archive = Buffer.concat([...localParts, centralDirectory, end])
const digest = createHash('sha256').update(archive).digest('hex')

const dist = join(projectRoot, 'dist')
await mkdir(dist, { recursive: true })
await writeFile(join(dist, archiveName), archive)
await writeFile(join(dist, 'SHA256SUMS.txt'), Buffer.from(`${digest}  ${archiveName}\n`, 'utf8'))

console.log(JSON.stringify({
  archive: `dist/${archiveName}`,
  checksums: 'dist/SHA256SUMS.txt',
  entries: paths.length,
  bytes: archive.length,
  sha256: digest,
  sourceDateEpoch: epoch,
}, null, 2))
