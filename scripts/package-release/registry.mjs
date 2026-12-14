/** A local read-only npm registry for clean checks of unpublished archives. */
import {createServer} from 'node:http';
import {createReadStream, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createGunzip} from 'node:zlib';

async function packageManifest(archive) {
  const stream = createReadStream(archive).pipe(createGunzip())
  const chunks = stream[Symbol.asyncIterator]()
  let buffered = Buffer.alloc(0)
  let ended = false
  async function fill(size) {
    while (buffered.length < size && !ended) {
      const next = await chunks.next()
      ended = next.done
      if (!ended) buffered = buffered.length ? Buffer.concat([buffered, next.value]) : next.value
    }
  }
  async function read(size) {
    await fill(size)
    if (buffered.length === 0 && ended) return null
    if (buffered.length < size) throw new Error('Package archive has a truncated tar header.')
    const value = buffered.subarray(0, size)
    buffered = buffered.subarray(size)
    return value
  }
  async function skip(size) {
    let remaining = size
    while (remaining > 0) {
      if (!buffered.length) {
        const next = await chunks.next()
        if (next.done) throw new Error('Package archive ends inside a tar entry.')
        buffered = next.value
      }
      const count = Math.min(remaining, buffered.length)
      buffered = buffered.subarray(count)
      remaining -= count
    }
  }
  try {
    while (true) {
      const header = await read(512)
      if (!header || header.every(byte => byte === 0)) break
      const name = header.toString('utf8', 0, 100).split('\0', 1)[0]
      const prefix = header.toString('utf8', 345, 500).split('\0', 1)[0]
      const path = prefix ? `${prefix}/${name}` : name
      const rawSize = header.toString('ascii', 124, 136).split('\0', 1)[0].trim()
      const size = Number.parseInt(rawSize || '0', 8)
      if (!Number.isSafeInteger(size) || size < 0) throw new Error('Package archive has an invalid tar entry size.')
      const type = header.toString('ascii', 156, 157)
      if (path === 'package/package.json' && (!type || type === '\0' || type === '0')) {
        if (size > 16 * 1024 * 1024) throw new Error('Package manifest is larger than 16 MiB.')
        const content = await read(size)
        if (!content) throw new Error('Package archive is missing package/package.json.')
        return JSON.parse(content.toString('utf8'))
      }
      await skip(size + (512 - size % 512) % 512)
    }
  } finally {
    stream.destroy()
  }
  throw new Error('Package archive is missing package/package.json.')
}

export async function archiveRegistry(release, directory) {
  const packages = new Map()
  for (const entry of release.packages) {
    const archive = join(directory, entry.file);
    const manifest = await packageManifest(archive);
    if (manifest.name !== entry.name || manifest.version !== entry.version) {
      throw new Error(`Archive metadata differs: ${entry.name}@${entry.version}`);
    }
    packages.set(entry.name, {entry, manifest})
  }
  const server=createServer((request,response)=>{
    const path=decodeURIComponent((request.url||'/').split('?')[0]);
    if(path.startsWith('/tarballs/')) {
      const file=path.slice('/tarballs/'.length);
      if(!release.packages.some(p=>p.file===file)){response.writeHead(404).end();return;}
      response.writeHead(200,{'content-type':'application/octet-stream'}).end(readFileSync(join(directory,file)));return;
    }
    const name=path.slice(1);const candidate=packages.get(name);
    if(!candidate){response.writeHead(404,{'content-type':'application/json'}).end(JSON.stringify({error:`No candidate package ${name}`}));return;}
    const {entry: p, manifest} = candidate;
    const base=`http://127.0.0.1:${server.address().port}`;
    response.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({name,'dist-tags':{latest:p.version},versions:{[p.version]:{...manifest,dist:{tarball:base+'/tarballs/'+p.file,integrity:p.integrity}}}}));
  });
  await new Promise((done,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',done);});
  return {url:`http://127.0.0.1:${server.address().port}`,close:()=>new Promise(done=>server.close(done))};
}
