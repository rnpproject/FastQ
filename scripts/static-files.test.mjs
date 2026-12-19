import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveStaticFile } from '../server/static-files.mjs';

async function getCacheControl(staticRoot, pathname) {
  const response = {
    headers: {},
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
      return this;
    },
    end() {
      return this;
    },
  };
  await serveStaticFile(response, new URL(`http://localhost${pathname}`), {
    staticRoot,
    staticBuildAvailable: true,
    securityHeaders: () => ({}),
    json() {},
  });
  assert.equal(response.status, 200);
  return response.headers['Cache-Control'];
}

test('unversioned app modules are revalidated while hashed bundles remain cacheable', async () => {
  const staticRoot = await mkdtemp(join(tmpdir(), 'fastq-static-files-'));
  try {
    await mkdir(join(staticRoot, 'assets'));
    await writeFile(join(staticRoot, 'pos-runtime.js'), 'export {};');
    await writeFile(join(staticRoot, 'assets', 'index-deadbeef.js'), 'export {};');

    assert.equal(await getCacheControl(staticRoot, '/pos-runtime.js'), 'no-cache');
    assert.equal(
      await getCacheControl(staticRoot, '/assets/index-deadbeef.js'),
      'public, max-age=3600',
    );
  } finally {
    await rm(staticRoot, { recursive: true, force: true });
  }
});

test('HTML templates keep nonces per response and refresh on rebuild', async () => {
  const staticRoot = await mkdtemp(join(tmpdir(), 'fastq-html-'));
  const file = join(staticRoot, 'index.html');
  const load = async (path) => {
    let nonce;
    let html;
    await serveStaticFile(
      {
        writeHead(status, headers) {
          assert.equal(status, 200);
          nonce = headers.nonce;
          assert.equal(headers['Cache-Control'], 'no-cache');
        },
        end(body) {
          html = body.toString();
        },
      },
      new URL(path, 'http://localhost'),
      { staticRoot, staticBuildAvailable: true, securityHeaders: (value) => ({ nonce: value }) },
    );
    assert.ok(nonce);
    return { nonce, html };
  };
  try {
    await writeFile(file, '<script></script>Kasir<script type="module"></script>');
    const first = await load('/');
    const second = await load('/dashboard');
    assert.notEqual(first.nonce, second.nonce);
    for (const { html, nonce } of [first, second]) {
      assert.equal(
        html,
        `<script nonce="${nonce}"></script>Kasir<script nonce="${nonce}" type="module"></script>`,
      );
    }
    await writeFile(file, 'Versi baru');
    assert.equal((await load('/')).html, 'Versi baru');
  } finally {
    await rm(staticRoot, { recursive: true, force: true });
  }
});
