// Optional rendered UI acceptance: npm run build, then run this script with PLAYWRIGHT_CORE pointing to a locally installed playwright-core entry and EDGE_EXE to Edge (or use a local Playwright Chromium).
// All native commands are mocked; external requests are blocked. No actual rclone configuration is read.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { preview } from 'vite';
const modulePath = process.env.PLAYWRIGHT_CORE;
const { chromium } = await import(modulePath ? pathToFileURL(modulePath).href : 'playwright-core');
const app = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true } });
const origin = 'http://127.0.0.1:' + app.httpServer.address().port;
const browser = await chromium.launch({ executablePath: process.env.EDGE_EXE || undefined, headless: true });
const context = await browser.newContext({ locale: 'nl-NL', viewport: { width: 900, height: 600 } });
const external = [];
await context.route('**/*', (route) => {
  if (route.request().url().startsWith(origin + '/')) return route.continue();
  external.push(route.request().url());
  return route.abort();
});
const rawDetail = 'RAW RequestID=abc StatusCode: 403 D:/中文/photos';
const path = 'D:/fixture/photos';
await context.addInitScript(({ rawDetail, path }) => {
  const note = { short: '', detail: '' };
  const rejection = { short: '有 3 条排除规则，不能清空整层', detail: rawDetail };
  const pair = { pairKey: 'fixture', pairSlot: 'a', srcIsLocal: true, dstIsLocal: false, aIsLocal: true };
  const job = { ...pair, id: 'fixture-copy', name: '临时（没存进配置）', kind: 'copy', src: path, dst: 'fixture:photos',
    openDir: null, lockedBy: null, isDraft: true, lastSummary: null };
  const sync = { ...job, id: 'fixture-sync', name: 'Delete extra files', kind: 'sync', isDraft: false };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback: () => 1,
    invoke: async (command) => {
      if (command === 'rcd_status') return { ok: false, alive: false, port: 1, pid: 2, rcloneVersion: '1.75.1', executeId: 'fixture',
        startupError: rejection, locks: {}, logDir: path, configPath: path + '/jobs.toml', activeCount: 0, sizeOnly: false };
      if (command === 'get_jobs') return [job, sync];
      if (command === 'job_state') return { state: 'idle' };
      if (command === 'tail_log') return { text: '', logPath: '' };
      if (command === 'list_local_folders') return [path];
      if (command === 'browser_remotes') return [{ id: path, label: path, isLocal: true, pairedWith: 'fixture:photos' }, { id: 'fixture:photos', label: 'fixture:photos', isLocal: false, pairedWith: path }];
      if (command === 'browser_list') return { path, entries: [], filteredNote: note, capabilities: note, canClearPrefix: false, clearNote: rejection, totalBytes: 0, totalCount: 0, fileCount: 0, dirCount: 0 };
      if (command === 'settings_current') return { jobsPath: path + '/jobs.toml', confPath: path + '/rclone.conf', confNote: note,
        defaults: { rcloneBin: 'C:/fixture/rclone.exe', rcloneBinExists: true, rcloneBinVersion: '1.75.1', logDir: path, logDirExists: true, logDirNote: note, flags: [], exclude: ['*.tmp'] },
        remotes: [], jobs: [], running: [] };
      if (command === 'plugin:app|version') return '0.3.1';
      if (command === 'plugin:updater|check') throw new Error('fixture update failed');
      if (command === 'open_config_folder') return new Promise((_, reject) => { window.rejectFolderFixture = () => reject(rejection); });
      if (command.startsWith('plugin:window|')) return;
      if (command === 'preview_mirror') throw rejection;
      throw new Error('Unexpected mock IPC: ' + command);
    },
  };
}, { rawDetail, path });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const table = (code) => JSON.parse(fs.readFileSync(new URL('../src/locales/' + code + '.json', import.meta.url), 'utf8'));
const names = {"en": "English", "zh-CN": "简体中文", "zh-TW": "繁體中文", "ja": "日本語", "ko": "한국어", "es": "Español", "pt-BR": "Português (Brasil)", "fr": "Français", "de": "Deutsch", "it": "Italiano", "ru": "Русский", "ar": "العربية", "hi": "हिन्दी", "id": "Bahasa Indonesia", "th": "ไทย", "tr": "Türkçe", "vi": "Tiếng Việt", "bn": "বাংলা"};
const load = async () => {
  await page.goto(origin);
  await page.locator('.deck-language').waitFor();
};
const getVisible = (locator) => locator.filter({ visible: true }).first();
const clickTab = async (label) => getVisible(page.locator('.deck-nav').getByText(label, { exact: true })).click();
const componentLocales = { en:'en_US', 'zh-CN':'zh_CN', 'zh-TW':'zh_TW', ja:'ja_JP', ko:'ko_KR',
  es:'es_ES', 'pt-BR':'pt_BR', fr:'fr_FR', de:'de_DE', it:'it_IT', ru:'ru_RU', ar:'ar_EG',
  hi:'hi_IN', id:'id_ID', th:'th_TH', tr:'tr_TR', vi:'vi_VN', bn:'bn_BD' };
const checks = [];
try {
  await load();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en', 'unsupported system locale falls back to English');
  await page.locator('.task-name').getByText(table('en')['临时（没存进配置）'], { exact:true }).waitFor({ timeout: 4000 });
  for (const [code, name] of Object.entries(names)) {
    const tr = table(code);
    console.log('checking', code);
    await page.locator('.deck-language').click();
    await page.locator('.ant-select-dropdown').getByText(name, { exact: true }).last().click();
    await page.waitForFunction((lang) => document.documentElement.lang === lang, code);
    assert.equal(await page.locator('html').getAttribute('dir'), code === 'ar' ? 'rtl' : 'ltr');
    const translated = tr['有 {0} 条排除规则，不能清空整层'].replace('{0}', '3');
    await page.locator('.deck-notice').getByText(translated, { exact: true }).waitFor();
    const detail = page.locator('.deck-notice').getByText(rawDetail, { exact: true });
    if (!(await detail.isVisible())) await page.locator('.deck-notice').getByRole('button', { name: tr['为什么？'], exact: true }).click();
    await detail.waitFor();
    assert.equal(await detail.textContent(), rawDetail);
    for (const tab of ['文件任务', '浏览文件', '设置']) {
      await clickTab(tr[tab]);
      if (tab === '浏览文件') {
        await page.getByText(tr['浏览本地文件'], { exact: true }).waitFor();
        const locale = (await import('antd/locale/' + componentLocales[code] + '.js')).default;
        const empty = (locale.default ?? locale).Empty?.description;
        if (empty) await page.locator('.browser-pane .ant-empty-description').filter({ hasText: empty, visible: true }).first().waitFor();
      }
      if (tab === '设置') {
        await page.getByText(tr['本机配置'], { exact: true }).first().waitFor();
        if (code === 'ar') {
          const pathField = page.getByLabel(tr['rclone 程序在哪'], { exact:true });
          assert.equal(await pathField.evaluate((input) => getComputedStyle(input).direction), 'ltr');
          assert.equal(await pathField.inputValue(), 'C:/fixture/rclone.exe');
        }
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, code + ' ' + tab + ' horizontal overflow: ' + overflow);
    }
    if (['en', 'de', 'ar'].includes(code)) {
      await clickTab(tr['文件任务']);
      await page.locator('.pair-bar .ant-select').nth(1).click();
      await page.locator('.ant-select-dropdown:visible').getByText(tr['单向同步（删除目标多余文件）'], { exact: false }).first().click();

      await page.getByRole('button', { name: tr['确认单向同步'], exact: false }).click({timeout:5000});
      await page.locator('.task-name').getByText('Delete extra files', { exact:true }).waitFor();
      const modal = page.getByRole('dialog');
      await modal.getByText(tr['这一趟还没列逐条名单'], { exact: true }).waitFor();
      await modal.getByRole('button', { name: tr['生成删除清单'], exact: true }).click();
      await modal.getByText(translated, { exact: true }).waitFor();
      await modal.getByRole('button', { name: tr['为什么？'], exact: true }).click();
      assert.equal(await modal.getByText(rawDetail, { exact: true }).textContent(), rawDetail);
      await modal.getByRole('button', { name: tr['取消'], exact: true }).click();
      await modal.waitFor({ state: 'hidden' });
      await page.locator('.deck-theme').getByText(tr['深色'], { exact: true }).click();
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.locator('.deck-theme').getByText(tr['浅色'], { exact: true }).click();
    }
    checks.push({ code, diagnostic: 'preserved', direction: code === 'ar' ? 'rtl' : 'ltr', views: 3,
      confirmation: ['en', 'de', 'ar'].includes(code) ? 'preview refusal and original diagnostic' : undefined });
  }
  await page.reload();
  await page.locator('.deck-language').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'bn', 'manual selection persists on reopen');
  await page.locator('.deck-language').click();
  await page.locator('.ant-select-dropdown').getByText(table('bn')['跟随系统'], { exact: true }).last().click();
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  await clickTab(table('en')['设置']);
  await page.getByRole('button', { name:table('en')['立即检查'], exact:true }).click();
  await page.getByText(table('en')['检查更新失败'], { exact:true }).waitFor();
  // A request that began in English must report its later failure in the new language.
  await page.getByRole('button', { name:table('en')['打开这个目录'], exact:true }).click();
  await page.waitForFunction(() => typeof window.rejectFolderFixture === 'function');
  await page.locator('.deck-language').click();
  await page.locator('.ant-select-dropdown').getByText(names.de, { exact:true }).last().click();
  await page.waitForFunction(() => document.documentElement.lang === 'de');
  await page.getByText(table('de')['检查更新失败'], { exact:true }).waitFor({ timeout: 4000 });
  await page.evaluate(() => window.rejectFolderFixture());
  await page.getByText(table('de')['{0}失败'].replace('{0}', table('de')['打开目录']), { exact:true }).waitFor({ timeout: 4000 });
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(JSON.stringify({ checks, errors, external }, null, 2));
} finally {
  await browser.close();
  app.httpServer.close();
}
