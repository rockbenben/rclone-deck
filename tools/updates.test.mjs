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

test('update checks and installs never overlap, and withdrawn releases clear the install entry', { timeout: 10000 }, async () => {
  globalThis.window = { crypto: globalThis.crypto };
  const { checkForUpdate, downloadAndInstall } = await import('../src/updates.ts');
  let reply;
  let checks = 0;
  const calls = [];
  const metadata = (rid) => ({ rid, currentVersion: '0.3.0', version: '0.3.1' });
  mockIPC((command, payload) => {
    calls.push([command, payload]);
    if (command === 'plugin:updater|check') {
      checks++;
      assert.equal(reply, undefined, 'overlapping updater IPC');
      return new Promise((resolve) => { reply = resolve; });
    }
    if (command === 'plugin:updater|download') return 301;
    if (command === 'plugin:updater|install') throw new Error('fixture installer failed');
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
  } finally {
    delete globalThis.window;
    hooks.deregister();
  }
});
