import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access } from 'node:fs/promises';

await access('dist/pos.html');
// Only exercise a disposable local server, with no database or external traffic.
const server = spawn(process.execPath, ['server/index.mjs'], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: '49876', DATABASE_URL: '' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const base = 'http://127.0.0.1:49876';
async function batch(path, count) {
  const timings = [];
  let cursor = 0;
  const start = performance.now();
  await Promise.all(
    Array.from({ length: 16 }, async () => {
      while (cursor++ < count) {
        const before = performance.now();
        const result = await fetch(base + path, { signal: AbortSignal.timeout(5000) });
        if (!result.ok) throw new Error(path + ' HTTP ' + result.status);
        await result.arrayBuffer();
        timings.push(performance.now() - before);
      }
    }),
  );
  const elapsed = performance.now() - start;
  timings.sort((a, b) => a - b);
  const percentile = (p) => timings[Math.ceil(p * count) - 1].toFixed(2);
  return {
    path,
    count,
    rps: Math.round((count * 1000) / elapsed),
    p50_ms: percentile(0.5),
    p95_ms: percentile(0.95),
    p99_ms: percentile(0.99),
  };
}
try {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw new Error('Server lokal gagal dimulai');
    }),
  ]);
  const results = [];
  for (const path of ['/api/health/live', '/', '/pos.html']) {
    await batch(path, 80);
    results.push(await batch(path, 800));
  }
  console.table(results);
} finally {
  server.kill();
}
