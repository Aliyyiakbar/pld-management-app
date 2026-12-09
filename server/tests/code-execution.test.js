// tests/code-execution.test.js
// Deterministic tests for the security scanner and sandboxed code runner.
const assert = require('node:assert');
const { scanCode } = require('../services/securityScanner');
const { runCode } = require('../services/codeRunner');

function testScannerBlocksDangerousPython() {
    const scan = scanCode('python', 'import os\nos.system("rm -rf /")');
    assert.equal(scan.safe, false, 'os import must be flagged');
    console.log('ok - scanner blocks dangerous python');
}

function testScannerAllowsCleanPython() {
    const scan = scanCode('python', 'print("hello")\nfor i in range(3):\n    print(i)');
    assert.equal(scan.safe, true, 'clean python must pass');
    console.log('ok - scanner allows clean python');
}

function testScannerBlocksNetworkAccess() {
    const scan = scanCode('python', 'import socket\ns = socket.socket()');
    assert.equal(scan.safe, false);
    const scan2 = scanCode('javascript', 'require("child_process").exec("ls")');
    assert.equal(scan2.safe, false);
    console.log('ok - scanner blocks network/process access');
}

async function testRunPython() {
    const result = await runCode('python', 'print(2 + 3)');
    assert.equal(result.success, true, `expected success, got: ${result.output}`);
    assert.ok(result.output.trim().startsWith('5'), `expected 5, got: ${result.output}`);
    console.log('ok - python executes in sandbox');
}

async function testRunJavaScript() {
    const result = await runCode('javascript', 'console.log(6 * 7)');
    assert.equal(result.success, true, `expected success, got: ${result.output}`);
    assert.ok(result.output.trim().startsWith('42'));
    console.log('ok - javascript executes in sandbox');
}

async function testTimeoutEnforced() {
    const start = Date.now();
    const result = await runCode('python', 'while True:\n    pass');
    const elapsed = Date.now() - start;
    assert.equal(result.success, false, 'infinite loop must not succeed');
    assert.ok(elapsed < 8000, `timeout must kill within ~5s (took ${elapsed}ms)`);
    console.log(`ok - infinite loop killed by timeout (${elapsed}ms)`);
}

async function testErrorCapture() {
    const result = await runCode('python', 'raise ValueError("boom")');
    assert.equal(result.success, false);
    assert.ok(result.output.includes('ValueError'), 'python error text must surface');
    console.log('ok - runtime errors are captured');
}

async function testUnsupportedLanguage() {
    const result = await runCode('cobol', 'DISPLAY "hi"');
    assert.equal(result.success, false);
    console.log('ok - unsupported languages rejected');
}

async function testTempCleanup() {
    const fs = require('fs');
    const path = require('path');
    const tempDir = path.join(__dirname, '..', 'temp');
    // Parallel test files constantly start their own executions, so directory
    // counts can never reach zero during the suite. Instead verify precisely:
    // tag our own execution with a unique marker — its workDir contains a
    // main.py with that marker — and assert no directory with our marker
    // survives. Foreign in-flight directories are irrelevant.
    const marker = `mk${Date.now()}${Math.random().toString(16).slice(2)}`;
    await runCode('python', `print("cleanup check") # ${marker}`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    let contaminated = false;
    if (fs.existsSync(tempDir)) {
        for (const entry of fs.readdirSync(tempDir)) {
            try {
                const content = fs.readFileSync(path.join(tempDir, entry, 'main.py'), 'utf8');
                if (content.includes(marker)) contaminated = true;
            } catch (e) { /* not a python dir or already gone — fine */ }
        }
    }
    assert.equal(contaminated, false, 'temp files must be cleaned up after execution');
    console.log('ok - temp files cleaned up');
}

async function run() {
    testScannerBlocksDangerousPython();
    testScannerAllowsCleanPython();
    testScannerBlocksNetworkAccess();
    await testRunPython();
    await testRunJavaScript();
    await testErrorCapture();
    await testUnsupportedLanguage();
    await testTempCleanup();
    await testTimeoutEnforced(); // last — slow by design
}

run();
