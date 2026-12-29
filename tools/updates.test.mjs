import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { mockIPC } from '@tauri-apps/api/mocks';

// Node 24 strips types natively; resolve only the app's extensionless TS imports.
const src = new URL('../src/', import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(src) && (specifier.startsWith('./') || specifier.startsWith('../')) && !/\.[a-z]+$/i.test(specifier)) {
      return next(specifier + '.ts', context);
    }
    return next(specifier, context);
  },
});

test('update installation never overlaps other updates or active file operations', { timeout: 10000 }, async () => {
  globalThis.window = { crypto: globalThis.crypto };
  const { checkForUpdate, downloadAndInstall } = await import('../src/updates.ts');
  const { runJob, browserCopy, browserRun, browserMkdir, settingsApply, runMirror } = await import('../src/api.ts');
  let reply;
  let checks = 0;
  let activeCount = 0;
  let automaticReply = null;
  let downloadReply;
  let installReply;
  let deferDownload = false;
  let deferInstall = false;
  let operationReply;
  let statusError = false;
  const calls = [];
  const metadata = (rid) => ({ rid, currentVersion: '0.3.0', version: '0.3.1' });
  mockIPC((command, payload) => {
    calls.push([command, payload]);
    if (command === 'plugin:updater|check') {
      checks++;
      if (automaticReply) return automaticReply;
      assert.equal(reply, undefined, 'overlapping updater IPC');
      return new Promise((resolve) => { reply = resolve; });
    }
    if (command === 'rcd_status') {
      if (statusError) throw new Error('fixture status failed');
      return { activeCount };
    }
    if (command === 'run_job') return new Promise(resolve => { operationReply = resolve; });
    if (command === 'plugin:updater|download') return deferDownload ? new Promise(resolve => { downloadReply = resolve; }) : 301;
    if (command === 'plugin:updater|install') {
      if (deferInstall) return new Promise((_, reject) => { installReply = reject; });
      throw new Error('fixture installer failed');
    }
    if (command === 'plugin:resources|close') return;
    throw new Error('Unexpected IPC command: ' + command);
  });
  async function untilRequest() {
    // The first request loads the updater module lazily.
    for (let i = 0; !reply && i < 500; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(typeof reply, 'function');
  }
  function respond(value) {
    const resolve = reply;
    reply = undefined;
    resolve(value);
  }
  try {
    await downloadAndInstall();
    assert.equal(checks, 0);
    const first = checkForUpdate(true);
    await untilRequest();
    assert.deepEqual(await checkForUpdate(true), { status: 'skipped' });
    respond(metadata(101));
    assert.deepEqual(await first, { status: 'available', version: '0.3.1' });

    const second = checkForUpdate(true);
    await untilRequest();
    await downloadAndInstall();
    assert.equal(checks, 2);
    respond(metadata(102));
    await second;

    const install = downloadAndInstall();
    await untilRequest();
    assert.deepEqual(await checkForUpdate(true), { status: 'skipped' });
    await downloadAndInstall();
    assert.equal(checks, 3);
    respond(metadata(103));
    await install;
    assert.deepEqual(calls.filter(([command]) => command === 'plugin:updater|install')
      .map(([, payload]) => payload), [{ updateRid: 103, bytesRid: 301 }]);
    assert.deepEqual(calls.filter(([command]) => command === 'plugin:resources|close')
      .map(([, payload]) => payload.rid), [101, 102, 301, 103]);

    const superseded = downloadAndInstall();
    await untilRequest();
    respond({ ...metadata(104), version: '0.3.2' });
    await superseded;
    assert.equal(calls.filter(([command]) => command === 'plugin:updater|download').length, 1,
      'a release other than the displayed version requires another explicit click');
    assert.equal(calls.filter(([command, payload]) => command === 'plugin:resources|close'
      && payload.rid === 104).length, 1);

    const confirmed = downloadAndInstall();
    await untilRequest();
    respond({ ...metadata(105), version: '0.3.2' });
    await confirmed;
    assert.deepEqual(calls.filter(([command]) => command === 'plugin:updater|install')
      .map(([, payload]) => payload.updateRid), [103, 105]);

    const withdrawn = downloadAndInstall();
    await untilRequest();
    respond(null);
    await withdrawn;
    await downloadAndInstall();
    assert.equal(checks, 6);

    // A user can switch to Settings while a copy or sync started elsewhere is still running.
    automaticReply = metadata(106);
    await checkForUpdate(true);
    const installs = () => calls.filter(([command]) => command === 'plugin:updater|install').length;
    const downloads = () => calls.filter(([command]) => command === 'plugin:updater|download').length;
    const beforeInstalls = installs();
    const beforeDownloads = downloads();
    activeCount = 1;
    await downloadAndInstall();
    assert.equal(downloads(), beforeDownloads, 'active backend work must prevent even starting the update download');
    assert.equal(installs(), beforeInstalls);
    activeCount = 0;
    statusError = true;
    await downloadAndInstall();
    assert.equal(installs(), beforeInstalls, 'unknown backend state cannot authorize installation');
    statusError = false;

    // Between sending a native transfer command and its acquiring a native scope lock,
    // rcd_status may still report zero. The frontend request itself must protect it.
    const pending = runJob('fixture-copy', false);
    await downloadAndInstall();
    assert.equal(downloads(), beforeDownloads, 'pending IPC must also prevent starting the download');
    operationReply({ state: 'done' });
    await pending;

    // A download can run in the background. Starting a transfer while it downloads is allowed,
    // but completing the download cannot restart the app while that transfer is outstanding.
    const waitFor = async (predicate) => {
      for (let i = 0; !predicate() && i < 300; i++) await new Promise(resolve => setTimeout(resolve, 10));
      assert.ok(predicate(), 'fixture did not reach expected IPC');
    };
    deferDownload = true;
    const updating = downloadAndInstall();
    await waitFor(() => downloadReply);
    activeCount = 1;
    downloadReply(301);
    await updating;
    assert.equal(installs(), beforeInstalls, 'a transfer begun during download must prevent installation');
    assert.equal(downloads(), beforeDownloads + 1);
    activeCount = 0;
    deferDownload = false;

    // Only the final handoff locks new mutations. An install failure must release it.
    deferInstall = true;
    const retry = downloadAndInstall();
    await waitFor(() => installReply);
    const protectedWrites = [() => runJob('fixture-copy', false), () => runMirror('fixture-sync', 'token'),
      () => browserCopy('a', 'file', 'b', 'file'), () => browserRun('token'), () => browserMkdir('a', 'dir'),
      () => settingsApply('token')];
    for (const write of protectedWrites) await assert.rejects(write(), error => error.short === '正在安装新版本');
    installReply(new Error('fixture installer failed'));
    await retry;
    operationReply = null;
    const afterFailure = runJob('fixture-copy', false);
    await waitFor(() => operationReply);
    operationReply({ state: 'done' });
    await afterFailure;
    assert.equal(installs(), beforeInstalls + 1);
  } finally {
    delete globalThis.window;
    hooks.deregister();
  }
});
