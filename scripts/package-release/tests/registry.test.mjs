import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import test from 'node:test';
import {archiveRegistry} from '../registry.mjs';

function tarFile(name, content) {
  const bytes = Buffer.from(content);
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(`${bytes.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write('00000000000\0', 136, 12, 'ascii');
  header.fill(0x20, 148, 156);
  header.write('0', 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  const padding = Buffer.alloc((512 - bytes.length % 512) % 512);
  return gzipSync(Buffer.concat([header, bytes, padding, Buffer.alloc(1024)]));
}

test('serves renamed package metadata from the archive without a staging directory', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-candidate-registry-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const name = '@ankdesh/ankdesh-flow';
  const version = '0.1.6-ankdesh.1';
  const file = 'flow.tgz';
  const manifest = {name, version, dependencies: {'@ankdesh/cordis': version}};
  writeFileSync(join(root, file), tarFile('package/package.json', JSON.stringify(manifest)));
  const registry = await archiveRegistry({packages: [{name, version, file}]}, root);
  t.after(() => registry.close());

  const response = await fetch(registry.url + '/' + encodeURIComponent(name));
  assert.equal(response.status, 200);
  const metadata = (await response.json()).versions[version];
  assert.deepEqual(metadata.dependencies, manifest.dependencies);
  const archive = await fetch(metadata.dist.tarball);
  assert.equal(archive.status, 200);
  assert.deepEqual(Buffer.from(await archive.arrayBuffer()), readFileSync(join(root, file)));
  await assert.rejects(archiveRegistry({packages: [{name, version: '0.0.0', file}]}, root), /Archive metadata differs/);
});
