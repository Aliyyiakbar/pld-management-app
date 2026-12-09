// tests/server-boot.smoke.test.js
// Regression guard: the server entrypoint must boot without crashing.
// (Catches dependency-level breakage like ESM-only packages being
// require()d from CommonJS — which took down production silently because
// unit tests mock the model layer.)
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('node:path');

async function testServerBoots() {
    const env = {
        ...process.env,
        SUPABASE_URL: process.env.SUPABASE_URL || 'https://placeholder.supabase.co',
        SUPABASE_KEY: process.env.SUPABASE_KEY || 'placeholder-key',
        JWT_SECRET: process.env.JWT_SECRET || 'smoke-test-secret-not-for-production',
        PORT: '0'
    };

    const child = spawn(process.execPath, ['-e', `
        process.env.PORT = '0';
        require('./index.js');
        setTimeout(() => { console.log('BOOT_OK'); process.exit(0); }, 3500);
    `], {
        cwd: path.join(__dirname, '..'),
        env,
        stdio: ['ignore', 'pipe', 'pipe']
    });

    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk.toString(); });
    child.stderr.on('data', (chunk) => { output += chunk.toString(); });

    const exitCode = await new Promise((resolve) => {
        const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(-1); }, 10000);
        child.on('exit', (code) => { clearTimeout(timer); resolve(code); });
    });

    assert.equal(exitCode, 0, `server process should exit cleanly, output was:\n${output.slice(-1500)}`);
    assert.ok(output.includes('BOOT_OK'), `server should reach steady state, output was:\n${output.slice(-1500)}`);
    console.log('ok - server entrypoint boots without crashing');
}

testServerBoots().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
