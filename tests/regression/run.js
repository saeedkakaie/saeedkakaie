#!/usr/bin/env node
/*
 * آزمون‌های بازگشتی ایرادهای فهرست اصلاحات IBP.
 * اجرا:  node tests/regression/run.js [مسیر app] [--only T1,T2] [--json خروجی.json]
 * هر آزمون داخل مرورگر (Playwright) روی داده نمونه همان شرکت اجرا می‌شود و
 * { pass, value, note } برمی‌گرداند. برای «قبل»، همین آزمون‌ها روی نسخه قبلی (worktree) اجرا می‌شوند.
 */
const path = require('path');
const fs = require('fs');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }

const args = process.argv.slice(2);
const appDir = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : path.join(__dirname, '../../app'));
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const only = opt('--only') ? opt('--only').split(',') : null;
const jsonOut = opt('--json');

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  await page.goto('file://' + path.join(appDir, 'index.html'));
  await page.waitForFunction(() => window.IBP && IBP.holding && IBP.holding.list && IBP.holding.list().length >= 6, null, { timeout: 300000 });
  await page.addScriptTag({ content: fs.readFileSync(path.join(__dirname, 'lib.js'), 'utf8') });
  // فایل‌های نمونه (مثلاً xlsx ذخیره‌شده با openpyxl) به‌صورت base64 در اختیار آزمون‌ها
  const fixDir = path.join(__dirname, 'fixtures'), fix = {};
  if (fs.existsSync(fixDir)) fs.readdirSync(fixDir).forEach((f) => { fix[f] = fs.readFileSync(path.join(fixDir, f)).toString('base64'); });
  await page.evaluate((fx) => { window.__FIX = fx; }, fix);
  for (const f of fs.readdirSync(__dirname).filter((f) => /^cases.*\.js$/.test(f)).sort()) {
    await page.addScriptTag({ content: fs.readFileSync(path.join(__dirname, f), 'utf8') });
  }
  const ids = await page.evaluate(() => window.__CASES.map((c) => c.id));
  const results = [];
  for (const id of ids) {
    if (only && only.indexOf(id) < 0) continue;
    const t0 = Date.now();
    let r;
    try {
      r = await page.evaluate(async (id) => {
        const c = window.__CASES.find((x) => x.id === id);
        try {
          const out = await c.run(window.__H);
          return Object.assign({ id: c.id, issue: c.issue, title: c.title }, out);
        } catch (e) {
          return { id: c.id, issue: c.issue, title: c.title, pass: false, error: String(e && e.message || e) };
        }
      }, id);
    } catch (e) { r = { id, pass: false, error: String(e.message || e) }; }
    r.ms = Date.now() - t0;
    results.push(r);
    const v = r.value !== undefined ? JSON.stringify(r.value) : '';
    console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id.padEnd(6)} ${String(r.title || '').slice(0, 60)}  ${v}${r.error ? '  ERR: ' + r.error : ''}${r.note ? '  — ' + r.note : ''}`);
  }
  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} passed` + (errors.length ? `; page errors: ${errors.length}` : ''));
  if (errors.length) console.log(errors.slice(0, 5).join('\n'));
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(results, null, 1));
  await browser.close();
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
