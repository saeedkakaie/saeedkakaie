/* آزمون‌های ایرادهای ۲۷ تا ۳۴ (ورود داده) */
(function () {
  var H = window.__H, sum = H.sum;
  function fileOf(name) {
    var b64 = (window.__FIX || {})[name];
    if (!b64) throw new Error('fixture ' + name + ' missing');
    var bin = atob(b64), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new File([u], name);
  }
  function perStr(per) { return Math.floor(per / 100) + '/' + String(per % 100).padStart(2, '0'); }
  function item(P, ent) { return P.items.filter(function (x) { return x.entity === ent; })[0]; }
  function sheet(ent, header, rows) { return { name: IBP.schema.entity(ent).label, rows: [header].concat(rows) }; }
  async function readFix() {
    try { var wb = await IBP.excel.readFile(fileOf('openpyxl-roundtrip.xlsx')); return { wb: wb, P: IBP.dataio.plan(wb.sheets) }; }
    catch (e) { return { err: String(e && e.message || e) }; }
  }

  // ---------- ۲۷: درصد از قالب سلول (numFmt) خوانده شود ----------
  H.add({ id: 'T27', issue: 27, title: 'سلول با قالب ٪ در Excel: ۱۵۰٪ همان ۱٫۵ و ۵٪ همان ۰٫۰۵ خوانده شود', run: async function () {
    await H.enter('ZMC');
    var r = await readFix();
    if (r.err) return { pass: false, value: { readError: r.err.slice(0, 90) } };
    var pr = item(r.P, 'products'), ch = item(r.P, 'channels');
    var like = pr && pr.records[0] && pr.records[0].likeRatio, disc = ch && ch.records[0] && ch.records[0].discount;
    return { pass: Math.abs(like - 1.5) < 1e-9 && Math.abs(disc - 0.05) < 1e-9, value: { likeRatio_150pct: like, discount_5pct: disc } };
  } });

  // ---------- ۲۸: هشدار «۱۰» در نظر درصدی ----------
  H.add({ id: 'T28', issue: 28, title: 'نظر «درصد تغییر» با مقدار ۱۰ (=۱۰۰۰٪) هشدار بدهد', run: async function () {
    var S = await H.enter('ZMC'), cyc = IBP.analytics.ctx().cycle, p = S.all('products')[0];
    var P = IBP.dataio.plan([sheet('demandInputs', ['ذینفع', 'محصول', 'از ماه', 'تا ماه', 'نوع نظر', 'مقدار'],
      [['مدیر فروش', p.code, perStr(cyc), perStr(cyc), 'درصد تغییر', 10], ['مدیر فروش', p.code, perStr(IBP.jalali.addMonths(cyc, 1)), perStr(IBP.jalali.addMonths(cyc, 1)), 'درصد تغییر', 0.1]])]);
    var it = item(P, 'demandInputs'), w = (it.warnings || []).filter(function (x) { return x.field === 'مقدار'; });
    return { pass: w.length === 1 && w[0].row === 2, value: { warnings: w.length, rows: it.records.length } };
  } });

  // ---------- ۲۹: خانه خالی: رکورد جدید پیش‌فرض، رکورد موجود مقدار قبلی ----------
  H.add({ id: 'T29', issue: 29, title: 'خانه خالی در به‌روزرسانی مقدار قبلی را نگه دارد؛ در رکورد جدید پیش‌فرض بگیرد', run: async function () {
    var S = await H.enter('ZMC'), p = S.all('products')[0];
    S.update('products', p.id, { safetyStockDays: 40 });
    var hdr = ['کد کالا', 'نام محصول', 'خانواده', 'کارخانه تولیدکننده', 'قیمت فروش واحد', 'بهای تمام‌شده واحد', 'ذخیره اطمینان (روز)', 'وزن خالص هر واحد (کیلوگرم)'];
    var fam = S.name('families', p.familyId), pl = S.get('plants', p.plantId).code;
    var P = IBP.dataio.plan([sheet('products', hdr, [[p.code, p.name, fam, pl, p.unitPrice, p.unitCost, null, null], ['NEW-929', 'محصول جدید آزمون', fam, pl, 1000, 800, null, 0.5]])]);
    await IBP.dataio.apply(P, 'merge');
    var up = S.byCode('products', p.code), nw = S.byCode('products', 'NEW-929');
    var ok = up.safetyStockDays === 40 && up.unitWeightKg === p.unitWeightKg && nw && nw.safetyStockDays === 15;
    return { pass: ok, value: { updatedSS: up.safetyStockDays, updatedWeight: up.unitWeightKg, weightBefore: p.unitWeightKg, newSS: nw && nw.safetyStockDays } };
  } });

  // ---------- ۳۰: یکسان‌سازی ي/ك، ارقام فارسی، کشیده و نیم‌فاصله ----------
  H.add({ id: 'T30', issue: 30, title: 'ي/ك عربی، رقم فارسی، کشیده و نیم‌فاصله مانع یافتن ارجاع نشود', run: async function () {
    var S = await H.enter('ZMC'), p = S.byCode('products', 'SPG-101') || S.all('products')[0], cyc = IBP.analytics.ctx().cycle;
    var fa = function (s) { return String(s).replace(/[0-9]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'[d]; }); };
    var fam = S.name('families', p.familyId).replace(/ی/g, 'ي').replace(/ک/g, 'ك');
    var famK = fam.length > 2 ? fam.slice(0, 2) + 'ـ' + fam.slice(2) : fam;
    var P = IBP.dataio.plan([
      sheet('products', ['کد کالا', 'نام محصول', 'خانواده', 'کارخانه تولیدکننده', 'قیمت فروش واحد', 'بهای تمام‌شده واحد'], [['NRM-930', 'آزمون یکسان‌سازی', famK, S.get('plants', p.plantId).code, 1000, 800]]),
      sheet('salesActuals', ['دوره', 'محصول', 'مقدار', 'مبلغ فروش'], [[fa(perStr(IBP.jalali.addMonths(cyc, -1))), fa(p.code), fa('1200'), 5000000]])
    ]);
    var a = item(P, 'products'), b = item(P, 'salesActuals');
    var ok = a.errors.length === 0 && a.records.length === 1 && b.errors.length === 0 && b.records.length === 1 && b.records[0].qty === 1200;
    return { pass: ok, value: { productErrors: a.errors.length, salesErrors: b.errors.length, firstError: (a.errors[0] || b.errors[0] || {}).msg } };
  } });

  // ---------- ۳۱: ردیف‌های هم‌کلید SAP جمع شوند؛ برگشتی کسر شود؛ گزارش ----------
  H.add({ id: 'T31', issue: 31, title: 'فروش SAP: ردیف‌های هم‌کلید و برگشتی جمع شوند و گزارش شوند', run: async function () {
    var S = await H.enter('ZMC'), p = S.all('products')[0], c = S.all('customers')[0], per = perStr(IBP.jalali.addMonths(IBP.analytics.ctx().cycle, -1));
    var P = IBP.dataio.plan([sheet('salesActuals', ['دوره', 'محصول', 'مشتری', 'مقدار', 'مبلغ فروش'],
      [[per, p.code, c.code, 1000, 9e8], [per, p.code, c.code, 500, 4.5e8], [per, p.code, c.code, -200, -1.8e8]])]);
    var it = item(P, 'salesActuals');
    var rec = it.records[0] || {};
    var ok = it.errors.length === 0 && it.records.length === 1 && rec.qty === 1300 && rec.revenue === 11.7e8 && it.aggregated === 2 && it.returns === 1 && it.warnings.length > 0;
    return { pass: ok, value: { records: it.records.length, qty: rec.qty, errors: it.errors.length, aggregated: it.aggregated, returns: it.returns } };
  } });

  // ---------- ۳۲: آمادگی بر اساس محصولات فعال و ارجاع بی‌صاحب ----------
  H.add({ id: 'T32', issue: 32, title: 'آمادگی داده: شمارش محصولات فعال، پیام اجرای دوباره پیش‌بینی، ارجاع بی‌صاحب', run: async function () {
    var S = await H.enter('ZMC'), isAct = function (p) { return p.active !== false && p.lifecycle !== 'توقف' && !(IBP.pc && IBP.pc.isByproduct(p.id)); };
    var ps = S.all('products').filter(isAct);
    S.update('products', ps[0].id, { active: false });
    S.insert('bom', { productId: 'missing-product', materialId: S.all('materials')[0].id, qtyPer: 1 });
    IBP.flow.invalidate();
    var rd = IBP.flow.readiness(), g = function (id) { return rd.filter(function (x) { return x.id === id; })[0] || {}; };
    var activeN = ps.length - 1, total = S.count('products');
    var ok = g('products').value === activeN && activeN < total && g('orphans').value >= 1 && !g('orphans').ok;
    return { pass: ok, value: { productsShown: g('products').value, activeExpected: activeN, orphans: g('orphans').value, statHint: g('stat').hint || '' } };
  } });

  // ---------- ۳۳: پاک کردن داده: هویت شرکت حفظ و پشتیبان/بازگردانی ----------
  H.add({ id: 'T33', issue: 33, title: 'پاک کردن داده نام/الگوی شرکت را نگه دارد و پیش از حذف پشتیبان بگیرد', run: async function () {
    var S = await H.enter('ZMC'), st = S.settings(), name = st.companyName, tpl = st.templateId, n = S.count('products');
    if (!IBP.dataio.clearCompany) { S.clearAll(); var st0 = S.settings(); return { pass: false, value: { companyNameAfter: st0.companyName || '', templateAfter: st0.templateId || '', undo: false } }; }
    await IBP.dataio.clearCompany();
    var st2 = S.settings(), cleared = S.count('products');
    var undone = await IBP.dataio.undo();
    var ok = st2.companyName === name && st2.templateId === tpl && cleared === 0 && undone && S.count('products') === n;
    return { pass: ok, value: { companyNameAfter: st2.companyName, productsAfterClear: cleared, productsAfterUndo: S.count('products') } };
  } });

  // ---------- ۳۴: فایل ذخیره‌شده با openpyxl خوانده شود ----------
  H.add({ id: 'T34', issue: 34, title: 'فایل Excel ذخیره‌شده با openpyxl (یادداشت، مسیر مطلق) خوانده شود', run: async function () {
    await H.enter('ZMC');
    var r = await readFix();
    if (r.err) return { pass: false, value: { readError: r.err.slice(0, 90) } };
    var pr = item(r.P, 'products');
    return { pass: r.P.errorsTotal === 0 && pr && pr.records.length === 1 && pr.records[0].code === 'TST-901', value: { sheets: r.wb.sheets.length, errors: r.P.errorsTotal, rows: r.P.rowsTotal } };
  } });
})();
