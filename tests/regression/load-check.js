#!/usr/bin/env node
/*
 * ایراد ۴۶: (۱) نسخه تک‌فایلی بدون پوشه‌های کناری اجرا شود؛ (۲) index.html تنها (مثل باز کردن از داخل zip)
 * به‌جای «در حال بارگذاری» بی‌پایان، پیام روشن نشان دهد.
 *   node tests/regression/load-check.js [مسیر app]
 */
const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const appDir = path.resolve(process.argv[2] || path.join(__dirname, '../../app'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ibp-load-'));
const single = path.join(tmp, 'single', 'IBP.html'), lone = path.join(tmp, 'lone', 'index.html');
fs.mkdirSync(path.dirname(lone), { recursive: true });
fs.copyFileSync(path.join(appDir, 'index.html'), lone);
const builder = path.join(appDir, 'tools', 'build_single.py');
const hasBuilder = fs.existsSync(builder);
if (hasBuilder) cp.execFileSync('python3', [builder, single], { stdio: 'ignore' });
(async () => {
  const b = await chromium.launch();
  const probe = async (f) => {
    const p = await (await b.newContext()).newPage();
    await p.goto('file://' + f);
    return p.waitForFunction(() => (window.IBP && IBP.holding && IBP.holding.list && IBP.holding.list().length >= 6) ? 'app-ok'
      : (document.querySelector('#boot') && /کامل بارگذاری نشد/.test(document.querySelector('#boot').textContent) ? 'clear-error' : null), null, { timeout: 60000 })
      .then((h) => h.jsonValue()).catch(() => 'stuck-loading');
  };
  const a = hasBuilder ? await probe(single) : 'no-single-file-build';
  const c = await probe(lone);
  await b.close();
  const pass = a === 'app-ok' && c === 'clear-error';
  console.log(`${pass ? 'PASS' : 'FAIL'}  T46    single-file: ${a}; index.html alone: ${c}`);
  process.exit(pass ? 0 : 1);
})();
