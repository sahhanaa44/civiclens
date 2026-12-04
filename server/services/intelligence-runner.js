// When INTELLIGENCE_SPAWN=true (Docker / Render) the Python analysis engine runs inside the same container and is supervised here.
const { spawn } = require('child_process');
const path = require('path');
function start() {
  const port = process.env.INTELLIGENCE_PORT || '8001';
  const cwd = path.join(__dirname, '..', '..', 'intelligence-service');
  let stopping = false, restarts = 0;
  const launch = () => {
    const child = spawn(process.env.PYTHON || 'python3', ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', port, '--workers', '1'], { cwd, stdio: 'inherit', env: process.env });
    child.on('exit', (code) => { if (stopping) return; console.warn(`Analysis engine exited (${code}); restarting...`); setTimeout(launch, Math.min(30000, 1000 * ++restarts)); });
    process.on('exit', () => { stopping = true; child.kill(); });
  };
  launch();
}
module.exports = { start };
