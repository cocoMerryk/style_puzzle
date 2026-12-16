import { spawn } from 'node:child_process';
import { mkdirSync, openSync, closeSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.PORT || 5199);
const address = `http://127.0.0.1:${port}`;
const log = new URL('../.runtime/server.log', import.meta.url);

async function running() {
  try {
    const response = await fetch(address + '/api/status', { signal: AbortSignal.timeout(1000) });
    const status = await response.json();
    return response.ok && status.model === 'FLUX 3.1 Image';
  } catch { return false; }
}

if (!await running()) {
  mkdirSync(new URL('../.runtime/', import.meta.url), { recursive: true });
  const descriptor = openSync(log, 'a', 0o600);
  const child = spawn(process.execPath, [fileURLToPath(new URL('server.mjs', import.meta.url))], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    detached: true,
    stdio: ['ignore', descriptor, descriptor],
  });
  child.on('error', error => console.error('启动失败：' + error.message));
  child.unref();
  closeSync(descriptor);
  for (let attempt = 0; attempt < 30 && !await running(); attempt++) await delay(200);
}

if (await running()) {
  console.log('风格拼图创作台已启动：' + address + '/');
  console.log('可以关闭此窗口。电脑重启后，请再次双击启动文件。');
} else {
  console.error('启动失败，请查看日志：' + fileURLToPath(log));
  try { console.error(readFileSync(log, 'utf8').slice(-2000)); } catch {}
  process.exitCode = 1;
}
