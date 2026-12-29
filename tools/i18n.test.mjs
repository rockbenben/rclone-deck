import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const src = new URL('../src/', import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(src) && /^(?:\.\.?\/)/.test(specifier) && !/\.[a-z]+$/i.test(specifier)) {
      return next(specifier + '.ts', context);
    }
    return next(specifier, context);
  },
});
const dir = new URL('../src/locales/', import.meta.url);
const read = (locale) => JSON.parse(fs.readFileSync(new URL(locale + '.json', dir), 'utf8'));
const slots = (text) => [...text.matchAll(/\{\d+\}/g)].map(([slot]) => slot).sort();

test('all shipped locales have every message and identical interpolation slots', async () => {
  const { languages } = await import('../src/i18n.ts');
  assert.equal(languages.length, 18);
  const base = read('zh-CN');
  const keys = Object.keys(base).sort();
  for (const { value } of languages) {
    const table = read(value);
    assert.deepEqual(Object.keys(table).sort(), keys, value);
    for (const key of keys) {
      assert.ok(typeof table[key] === 'string' && table[key].trim(), value + ': ' + key);
      assert.deepEqual(slots(table[key]), slots(key), value + ': ' + key);
    }
  }
});

test('locale negotiation, persistence, document direction, native notes and path interpolation', async () => {
  const { detectLocale, setLanguage, currentLocale, t, backendText, languages } = await import('../src/i18n.ts');
  const { localizeNote, plainNote } = await import('../src/errors.ts');
  assert.equal(detectLocale(['zh-Hant-HK']), 'zh-TW');
  assert.equal(detectLocale(['zh-Hans-HK']), 'zh-CN');
  assert.equal(detectLocale(['zh-Hans-TW']), 'zh-CN');
  assert.equal(detectLocale(['zh-Hant-CN']), 'zh-TW');
  assert.equal(detectLocale(['zh-SG']), 'zh-CN');
  assert.equal(detectLocale(['fr-CA', 'ja-JP']), 'fr');
  assert.equal(detectLocale(['nl-NL', 'ja-JP']), 'ja');
  assert.equal(detectLocale(['pt-PT']), 'pt-BR');
  assert.equal(detectLocale(['de-AT']), 'de');
  assert.equal(detectLocale(['hi-IN']), 'hi');
  assert.equal(detectLocale(['id-ID']), 'id');
  assert.equal(detectLocale(['bn-BD']), 'bn');
  assert.equal(detectLocale(['es-419']), 'es');
  assert.equal(detectLocale(['ko-KR']), 'ko');
  assert.equal(detectLocale(['ar-SA']), 'ar');
  assert.equal(detectLocale(['x-unknown']), 'en');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
  } });
  globalThis.document = { documentElement: {} };
  const diagnostic = 'RAW rclone RequestID=123 {code:403} D:/中文/photos';
  const raw = { short: '有 3 条排除规则，不能清空整层', detail: diagnostic };
  const local = plainNote('名字还是空的。', '这一趟没有要动的东西。');
  const path = 'D:/中文/{0}/some file.png';
  for (const { value } of languages) {
    setLanguage(value);
    assert.equal(currentLocale(), value);
    assert.equal(values.get('deck.language'), value);
    assert.equal(document.documentElement.lang, value);
    assert.equal(document.documentElement.dir, value === 'ar' ? 'rtl' : 'ltr');
    const table = read(value);
    assert.equal(t('文件任务'), table['文件任务']);
    assert.equal(t('上移 {0}', path), table['上移 {0}'].replace('{0}', path));
    assert.equal(backendText(raw.short), table['有 {0} 条排除规则，不能清空整层'].replace('{0}', '3'));
    const startup = '那个位置上没有 rclone 可执行文件：{0}。去「设置」里「rclone 程序在哪」那一格，填本机 rclone 的完整路径，填完重开面板。';
    const missingBin = 'D:/fixture/双语/rclone.exe';
    const nativeStartup = localizeNote({ short: startup.replace('{0}', missingBin), detail: '' });
    assert.equal(nativeStartup.short, table[startup].replace('{0}', missingBin));
    assert.equal(nativeStartup.originalShort, undefined);
    assert.equal(nativeStartup.detail, '');
    assert.equal(localizeNote(raw).detail, diagnostic);
    if (value !== 'zh-CN') {
      const unknown = localizeNote({ short: '未登记的原生故障', detail: diagnostic });
      assert.equal(unknown.short, table['后台消息（原文见详情）']);
      assert.equal(unknown.originalShort, '未登记的原生故障');
      assert.equal(unknown.detail, diagnostic);
    }
    assert.equal(localizeNote(local).short, table['名字还是空的。']);
    assert.equal(localizeNote(local).detail, table['这一趟没有要动的东西。']);
    assert.equal(backendText(diagnostic), diagnostic);
  }
  setLanguage('auto');
  assert.equal(values.get('deck.language'), 'auto');
  delete globalThis.document;
  delete globalThis.localStorage;
  hooks.deregister();
});
