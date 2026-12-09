// server/services/codeRunner.js
//
// Sandboxed code execution. Non-blocking (async execFile — the event loop
// is never frozen, even while a student's infinite loop burns its 5s),
// shell-free (execFile with argument arrays — no shell interpolation),
// and self-cleaning (every execution gets its own temp subdirectory which
// is removed afterwards, so compiled artifacts can't accumulate).

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TEMP_DIR = path.join(__dirname, '..', 'temp');
const TIMEOUT = 5000; // 5 seconds max
const MAX_OUTPUT = 1024 * 10; // 10KB max output

if (!fs.existsSync(TEMP_DIR)) {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
} else {
  // Sweep stale execution directories on startup — if the process ever
  // dies mid-execution, the per-run subdirectory would otherwise persist
  // forever. Nothing is in-flight at module load time by definition.
  try {
    // Only sweep directories older than 10 minutes: in production nothing
    // is in-flight at boot, but tests may load this module in parallel
    // processes while executions run — fresh directories must survive.
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const entry of fs.readdirSync(TEMP_DIR)) {
      try {
        const stat = fs.statSync(path.join(TEMP_DIR, entry));
        if (stat.mtimeMs < cutoff) {
          fs.rmSync(path.join(TEMP_DIR, entry), { recursive: true, force: true });
        }
      } catch (e) { /* entry vanished — fine */ }
    }
  } catch (e) {
    // best-effort sweep
  }
}

// spawn-based execFile replacement. We manage the timeout ourselves so that
// on POSIX the child runs as a process-group leader (detached: true) and the
// WHOLE GROUP is SIGKILLed on timeout — otherwise a student could background
// grandchildren (`os.system("python3 x.py &")`) that outlive the killed parent
// and burn server CPU forever. Windows has no negative-pid group kill; there
// the direct child is killed and the orphan janitor below is the backstop.
function execFileAsync(command, args, options) {
  return new Promise((resolve, reject) => {
    const isPosix = process.platform !== 'win32';
    let child;
    try {
      child = spawn(command, args, { ...options, detached: isPosix });
    } catch (err) {
      reject(err);
      return;
    }

    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;

    const finishTimeout = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const err = new Error('Process timed out');
      err.killed = true;
      err.signal = 'SIGKILL';
      err.stdout = stdout;
      err.stderr = stderr;
      reject(err);
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
      // A detached grandchild can inherit our stdout/stderr pipes, which
      // prevents the 'close' event from ever firing even after the direct
      // child is dead — the promise would hang forever. Destroy the streams
      // and force-settle after a short grace period.
      try { child.stdout.destroy(); } catch (e) { /* fine */ }
      try { child.stderr.destroy(); } catch (e) { /* fine */ }
      setTimeout(finishTimeout, 500);
    }, options.timeout);
    if (timer.unref) timer.unref();

    child.stdout.on('data', (d) => {
      if (stdout.length < options.maxBuffer) stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      if (stderr.length < options.maxBuffer) stderr += d.toString();
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      err.stdout = stdout;
      err.stderr = stderr;
      reject(err);
    });

    const settleClose = (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (timedOut || signal) {
        const err = new Error(signal ? `Process killed with ${signal}` : 'Process timed out');
        err.killed = true;
        err.signal = signal || 'SIGKILL';
        err.code = code;
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else if (code !== 0) {
        const err = new Error(`Process exited with code ${code}`);
        err.code = code;
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else {
        resolve({ stdout, stderr });
      }
    };

    child.on('close', settleClose);

    // 'exit' fires when the direct child dies; 'close' waits for the stdio
    // pipes, which a detached grandchild can hold open indefinitely. Treat
    // 'exit' as authoritative: flush pipes for a short grace period, then
    // settle with whatever output arrived.
    child.on('exit', (code, signal) => {
      // The direct child is dead — the kill timer has nothing left to do.
      // Clear it immediately so a slow pipe flush near the deadline can't
      // misreport a successful execution as a timeout.
      clearTimeout(timer);
      setTimeout(() => {
        if (!settled) {
          try { child.stdout.destroy(); } catch (e) { /* fine */ }
          try { child.stderr.destroy(); } catch (e) { /* fine */ }
          settleClose(code, signal);
        }
      }, 300);
    });
  });
}

function killTree(child) {
  try {
    if (process.platform !== 'win32' && child.pid) {
      // negative pid = the whole process group
      process.kill(-child.pid, 'SIGKILL');
    } else {
      child.kill('SIGKILL');
    }
  } catch (e) {
    try { child.kill('SIGKILL'); } catch (e2) { /* already dead */ }
  }
}

// Orphan janitor: any process whose cwd is inside the execution temp dir is
// by definition student code (legit executions are killed/cleaned before their
// workDir is removed — a survivor means detached escape). Catches even
// start_new_session escapees, because detached children inherit the cwd.
function reapOrphans() {
  if (process.platform === 'win32') return;
  let pids;
  try {
    pids = fs.readdirSync('/proc').filter((e) => /^\d+$/.test(e));
  } catch (e) {
    return; // no /proc (non-linux posix) — best effort only
  }
  for (const pid of pids) {
    try {
      const cwd = fs.readlinkSync(`/proc/${pid}/cwd`);
      if (cwd.startsWith(TEMP_DIR)) {
        process.kill(Number(pid), 'SIGKILL');
      }
    } catch (e) { /* process gone or no permission — fine */ }
  }
}

// Periodic sweep as a backstop — immediate sweeps can miss a race where the
// escapee has not been scheduled yet when cleanup runs.
if (process.platform !== 'win32') {
  const sweeper = setInterval(reapOrphans, 30000);
  if (sweeper.unref) sweeper.unref();
}

function baseOptions(cwd) {
  return {
    timeout: TIMEOUT,
    maxBuffer: MAX_OUTPUT,
    cwd,
    env: { PATH: process.env.PATH }, // minimal env, no secrets
  };
}

async function runCode(language, code) {
  const id = crypto.randomBytes(8).toString('hex');
  const startTime = Date.now();
  const workDir = path.join(TEMP_DIR, id);
  fs.mkdirSync(workDir, { recursive: true });

  try {
    switch (language) {
      case 'python':
        return await runPython(workDir, code, startTime);
      case 'javascript':
        return await runJavaScript(workDir, code, startTime);
      case 'java':
        return await runJava(workDir, code, startTime);
      case 'c':
        return await runC(workDir, code, startTime);
      case 'cpp':
        return await runCpp(workDir, code, startTime);
      case 'csharp':
        return await runCSharp(workDir, code, startTime);
      default:
        return { success: false, output: 'Language not supported for execution', exitCode: 1 };
    }
  } finally {
    cleanup(workDir);
  }
}

function success(output, startTime) {
  return {
    success: true,
    output,
    exitCode: 0,
    executionTime: Date.now() - startTime
  };
}

async function runPython(workDir, code, startTime) {
  const filePath = path.join(workDir, 'main.py');
  fs.writeFileSync(filePath, code);

  const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
  try {
    const { stdout } = await execFileAsync(pythonCmd, [filePath], baseOptions(workDir));
    return success(stdout, startTime);
  } catch (error) {
    if (error.code === 'ENOENT' && pythonCmd === 'python3') {
      try {
        const { stdout } = await execFileAsync('python', [filePath], baseOptions(workDir));
        return success(stdout, startTime);
      } catch (err2) {
        return handleExecError(err2, startTime);
      }
    }
    return handleExecError(error, startTime);
  }
}

async function runJavaScript(workDir, code, startTime) {
  const filePath = path.join(workDir, 'main.js');
  fs.writeFileSync(filePath, code);

  try {
    const { stdout } = await execFileAsync('node', [filePath], baseOptions(workDir));
    return success(stdout, startTime);
  } catch (error) {
    return handleExecError(error, startTime);
  }
}

async function runC(workDir, code, startTime) {
  const srcPath = path.join(workDir, 'main.c');
  const outPath = path.join(workDir, 'main.out');
  fs.writeFileSync(srcPath, code);

  try {
    await execFileAsync('gcc', [srcPath, '-o', outPath, '-lm'], baseOptions(workDir));
    const { stdout } = await execFileAsync(outPath, [], baseOptions(workDir));
    return success(stdout, startTime);
  } catch (error) {
    return handleExecError(error, startTime);
  }
}

async function runCpp(workDir, code, startTime) {
  const srcPath = path.join(workDir, 'main.cpp');
  const outPath = path.join(workDir, 'main.out');
  fs.writeFileSync(srcPath, code);

  try {
    await execFileAsync('g++', [srcPath, '-o', outPath], baseOptions(workDir));
    const { stdout } = await execFileAsync(outPath, [], baseOptions(workDir));
    return success(stdout, startTime);
  } catch (error) {
    return handleExecError(error, startTime);
  }
}

async function runJava(workDir, code, startTime) {
  const classMatch = code.match(/class\s+(\w+)/);
  const className = classMatch ? classMatch[1] : 'Main';

  const filePath = path.join(workDir, `${className}.java`);
  fs.writeFileSync(filePath, code);

  try {
    await execFileAsync('javac', [filePath], baseOptions(workDir));
    const { stdout } = await execFileAsync('java', ['-cp', workDir, className], baseOptions(workDir));
    return success(stdout, startTime);
  } catch (error) {
    return handleExecError(error, startTime);
  }
}

async function runCSharp(workDir, code, startTime) {
  const filePath = path.join(workDir, 'main.cs');
  fs.writeFileSync(filePath, code);

  try {
    const { stdout } = await execFileAsync('dotnet-script', [filePath], baseOptions(workDir));
    return success(stdout, startTime);
  } catch (error) {
    return handleExecError(error, startTime);
  }
}

function handleExecError(error, startTime) {
  // Timeout — killed by the timeout option
  if (error.killed || error.signal === 'SIGKILL' || error.signal === 'SIGTERM') {
    return {
      success: false,
      output: 'Error: Code execution timed out (5 second limit)',
      exitCode: 1,
      executionTime: Date.now() - startTime
    };
  }

  let errorOutput = error.stderr?.toString() || error.message || 'Unknown error';

  // Strip server paths and temp dir names from error messages
  errorOutput = errorOutput.replace(/[^\s]*temp[^\s]*[\\/][a-f0-9]{16}[\\/]/g, '');
  errorOutput = errorOutput.replace(/[^\s]*temp[\\/][a-f0-9]{16}[\\/]/g, '');
  errorOutput = errorOutput.replace(/main\.(py|js|c|cpp|cs|java)/g, 'main.$1');

  return {
    success: false,
    output: errorOutput.trim() || 'Unknown error',
    exitCode: typeof error.code === 'number' ? error.code : 1,
    executionTime: Date.now() - startTime
  };
}

function cleanup(workDir) {
  try {
    fs.rmSync(workDir, { recursive: true, force: true });
  } catch (e) {
    // Ignore cleanup errors
  }
  reapOrphans();
}

module.exports = { runCode, TIMEOUT };
