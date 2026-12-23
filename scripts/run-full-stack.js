const { spawn } = require('child_process');
const net = require('net');
const path = require('path');

const workspaceRoot = path.resolve(__dirname, '..');
const backendDir = path.join(workspaceRoot, 'backend');
const frontendDir = path.join(workspaceRoot, 'frontend');

const backendPort = 5050;
const frontendPort = 5500;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForPortOpen(port, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isPortOpen(port)) {
      return true;
    }
    await sleep(500);
  }
  return false;
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(1000);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => {
      resolve(false);
    });
    socket.connect(port, '127.0.0.1');
  });
}

function startProcess(label, command, args, cwd) {
  console.log(`\nStarting ${label}...`);
  const child = spawn(command, args, {
    cwd,
    stdio: 'inherit',
    shell: true,
  });

  child.on('exit', (code) => {
    if (code !== 0) {
      console.error(`${label} exited with code ${code}`);
    }
  });
}

(async () => {
  const backendRunning = await isPortOpen(backendPort);
  if (backendRunning) {
    console.log(`Backend already available at http://localhost:${backendPort}`);
  } else {
    const nodeCommand = process.platform === 'win32' ? 'node.exe' : 'node';
    startProcess('backend', nodeCommand, ['server.js'], backendDir);
    const ready = await waitForPortOpen(backendPort);
    if (ready) {
      console.log(`Backend is now available at http://localhost:${backendPort}`);
    } else {
      console.warn(`Backend did not become ready on port ${backendPort} in time.`);
    }
  }

  const frontendRunning = await isPortOpen(frontendPort);
  if (frontendRunning) {
    console.log(`Frontend already available at http://localhost:${frontendPort}`);
  } else {
    const pythonCommand = process.platform === 'win32' ? 'python' : 'python3';
    startProcess('frontend', pythonCommand, ['-m', 'http.server', String(frontendPort)], frontendDir);
  }
})();
