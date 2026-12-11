import { spawn } from 'node:child_process';
import http from 'node:http';

const DEV_URL = 'http://localhost:5173';
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
        } else {
          setTimeout(check, 250);
        }
      });
    };
    check();
  });
}

const vite = spawn(npxCmd, ['vite'], { stdio: 'inherit', shell: true });
let electronProc = null;

function shutdown(code = 0) {
  if (electronProc && !electronProc.killed) electronProc.kill();
  if (!vite.killed) vite.kill();
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

try {
  await waitForServer(DEV_URL);
  electronProc = spawn(npxCmd, ['electron', '.'], {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, VITE_DEV_SERVER_URL: DEV_URL },
  });
  electronProc.on('exit', (code) => shutdown(code ?? 0));
} catch (err) {
  console.error(err);
  shutdown(1);
}
