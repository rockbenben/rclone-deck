import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const hooks = path.resolve(here, '../src-tauri/installer-hooks.nsh');
const compiler = [process.env.MAKENSIS_EXE, ...[process.env.LOCALAPPDATA, process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Local')]
  .filter(Boolean).flatMap(dir => ['NSIS', 'NSIS-3.13'].flatMap(name => ['Bin/makensis.exe', 'makensis.exe'].map(file => path.join(dir, 'tauri', name, file))))]
  .find(candidate => candidate && fs.existsSync(candidate)) || 'makensis.exe';

// Compile a standalone fixture containing only the production pre-install/uninstall
// macros. Never run the product installer or touch an actual installation/registry.
test('busy NSIS guard preserves active executables, resources and updater handoff', { skip: process.platform !== 'win32', timeout: 60000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deck installer guard '));
  assert.equal(path.dirname(root), path.resolve(os.tmpdir()), 'fixture must stay in the temporary directory');
  const target = path.join(root, 'fixture root');
  fs.mkdirSync(target);
  const executable = path.join(target, 'rclone-deck.exe');
  const icon = path.join(target, 'rclone-deck-taskbar.ico');
  const marker = path.join(root, 'guard passed');
  const check = path.join(root, 'check.exe');
  const active = new Set();
  const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const compile = (name, body) => {
    const file = path.join(root, name + '.nsi');
    fs.writeFileSync(file, body);
    const result = spawnSync(compiler, ['/V2', file], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 30000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  };
  const start = async (...args) => {
    const child = spawn(executable, ['/S', ...args], { windowsHide: true, stdio: 'ignore' });
    active.add(child);
    child.once('close', () => active.delete(child));
    await once(child, 'spawn');
    await sleep(200);
    assert.equal(child.exitCode, null, 'fixture process must still be running');
    return child;
  };
  const stop = async child => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const closed = once(child, 'close');
    child.kill();
    await closed;
  };
  const run = (expected, ...args) => {
    fs.rmSync(marker, { force: true });
    const result = spawnSync(check, ['/S', ...args], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000 });
    assert.ifError(result.error);
    assert.equal(result.status, expected, args.join(' ') + '\n' + result.stdout + result.stderr);
    assert.equal(fs.existsSync(marker), expected === 0, 'guard must prevent subsequent writes on refusal');
  };

  // Use a harmless running NSIS EXE instead of a real rclone task. The fixture
  // only holds its own image open and exits after a short or long delay.
  try {
    compile('holder', `Unicode true
Name "Guard fixture holder"
RequestExecutionLevel user
SilentInstall silent
OutFile "${executable}"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
Section
  \${GetParameters} $0
  \${GetOptions} $0 "/SHORT" $1
  \${If} \${Errors}
    Sleep 30000
  \${Else}
    Sleep 1500
  \${EndIf}
SectionEnd
`);
    compile('check', `Unicode true
Name "Guard fixture check"
RequestExecutionLevel user
SilentInstall silent
OutFile "${check}"
InstallDir "${target}"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!define MAINBINARYNAME "rclone-deck"
Var UpdateMode
!include "${hooks}"
Section
  \${GetParameters} $0
  \${GetOptions} $0 "/UPDATE" $1
  \${IfNot} \${Errors}
    StrCpy $UpdateMode 1
  \${EndIf}
  \${GetOptions} $0 "/CHECKUNINSTALL" $1
  \${If} \${Errors}
    !insertmacro NSIS_HOOK_PREINSTALL
  \${Else}
    !insertmacro NSIS_HOOK_PREUNINSTALL
  \${EndIf}
  FileOpen $0 "${marker}" w
  FileWrite $0 "guard passed"
  FileClose $0
SectionEnd
`);
    fs.writeFileSync(icon, 'fixture resource');
    const before = [digest(executable), digest(icon)];
    run(0); // idle install
    run(0, '/CHECKUNINSTALL'); // idle uninstall

    const other = await start();
    run(1); // manual install must not kill a process
    run(1, '/CHECKUNINSTALL'); // neither may uninstall
    assert.equal(other.exitCode, null);
    const updater = await start('/SHORT');
    const updaterClosed = once(updater, 'close');
    run(1, '/UPDATE'); // own updater may exit, but another instance remains
    await updaterClosed;
    assert.equal(other.exitCode, null, 'other profile must remain alive');
    await stop(other);

    const handoff = await start('/SHORT');
    const handoffClosed = once(handoff, 'close');
    run(0, '/UPDATE'); // bounded wait allows the updater's own process to exit
    await handoffClosed;
    run(0, '/UPDATE'); // retry while idle

    // The other installed resource can also be held by an unrelated process;
    // a read handle is enough to reject the installer's exclusive write check.
    const lock = fs.openSync(icon, 'r');
    try {
      run(1);
      run(1, '/CHECKUNINSTALL');
    } finally { fs.closeSync(lock); }
    run(0);
    assert.deepEqual([digest(executable), digest(icon)], before, 'the fixture checks must never truncate held files');
  } finally {
    await Promise.all([...active].map(stop));
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
