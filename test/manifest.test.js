import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

test('manifest pins the verified DSH release and loads no third-party runtime dependency', () => {
  assert.equal(manifest.name, '@local/dsh-archived-session-cleaner')
  assert.equal(manifest.version, '1.0.3')
  assert.equal(manifest.engines.dsh, '0.3.0-rc.4')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.dsh.client.immediately, true)
  assert.deepEqual(manifest.dsh.client.inject, [
    '@deepseek-ai/dsh-client-connection',
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-ui-layout',
    '@deepseek-ai/dsh-client-ui-renderer',
    '@deepseek-ai/dsh-client-ui-workspace',
  ])
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), [])
})

test('host and client entry files published by the manifest exist and are nonempty', async () => {
  assert.equal(manifest.exports['.'], './index.js')
  assert.equal(manifest.exports['./client'], './client.js')
  assert.ok((await readFile(new URL('../index.js', import.meta.url), 'utf8')).length > 0)
  assert.ok((await readFile(new URL('../client.js', import.meta.url), 'utf8')).length > 0)
})
