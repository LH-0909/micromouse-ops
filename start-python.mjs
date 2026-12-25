import {spawn} from 'node:child_process';

const windows = process.platform === 'win32';
const port = process.env.PORT || '4190';
const args = windows
  ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'open-platform.ps1', '-Foreground', '-Port', port]
  : ['-B', 'launch.py', '--port', port];
const child = spawn(windows ? 'powershell.exe' : 'python3', args, {
  stdio: 'inherit', cwd: new URL('.', import.meta.url)
});
child.on('error', error => {
  console.error('Unable to start the Python 3.10+ service:', error.message);
  process.exitCode = 1;
});
child.on('exit', code => { process.exitCode = code ?? 1; });
