/* آزمون‌های ایرادهای ۱۵ تا ۲۶ (اولویت ۲ و ۳) */
(function () {
  var H = window.__H, sum = H.sum;
  function wt(p) { return (p.unitWeightKg || 0) / 1000; }
  function isoOf(per, day) {
    var y = Math.floor(per / 100), m = per % 100, g = IBP.jalali.toGregorian(y, m, day || 15);
    return g.gy + '-' + String(g.gm).padStart(2, '0') + '-' + String(g.gd).padStart(2, '0');
  }
  function rel(a, b) { return Math.abs(a - b) / Math.max(1, Math.abs(b)); }

  // ---------- ۱۵: برنامه تأییدشده مبنای مالی، تأمین و هلدینگ ----------
  H.add({ id: 'T15', issue: 15, title: 'پس از تأیید: مالی و تأمین همان تن و درآمد چرخه IBP را نشان دهند', run: async function () {
    await H.enter('ZMC');
    await IBP.flow.approve('آزمون');
    var r = H.flow();
    var f = IBP.finance.current();
    var sp = IBP.supply.current().plan;
    var spTons = sum(sp.rows, function (x) { return sum(x.demand.map(function (d, t) { return Math.max(0, d - x.shortage[t]); })) * wt(x.product); });
    var ok = rel(f.kpi.revenue, r.kpi.revenue) < 0.005 && rel(spTons, r.kpi.feasibleTons) < 0.005;
    return { pass: ok, value: { flowTons: H.r0(r.kpi.feasibleTons), supplyTons: H.r0(spTons), flowRevenueBn: H.r0(r.kpi.revenue / 1e9, 1), financeRevenueBn: H.r0(f.kpi.revenue / 1e9, 1) } };
  } });

  // ---------- ۱۶: هشدار، داشبورد و دقت بر مبنای نسخه تأییدشده ----------
  H.add({ id: 'T16', issue: 16, title: 'دقت و داشبورد از برنامه تأییدشده (در صورت وجود) استفاده کنند', run: async function () {
    var S = await H.enter('ZMC');
    var A = IBP.analytics, J = IBP.jalali, cyc = A.ctx().cycle, per = J.addMonths(cyc, -1), fc = J.addMonths(cyc, -2);
    var accCons = A.accuracy([per]).accuracy;
    // برنامه تأییدشده چرخه قبل: صفر برای ماه گذشته ← دقت آن باید صفر شود
    var add = S.all('products').map(function (p) { return { id: S.uid(), version: 'تأییدشده', cycle: fc, period: per, productId: p.id, qty: 0 }; });
    S.replaceAll('forecasts', S.all('forecasts').concat(add));
    var accAppr = A.accuracy([per]).accuracy;
    // داشبورد: درآمد آینده از نسخه تأییدشده چرخه جاری
    await IBP.flow.approve('آزمون');
    var r = H.flow();
    var dash = sum(r.periods, function (p) { return A.forecastTotal(p, undefined, cyc).revenue; });
    var ok = accCons > 0.3 && accAppr < 0.05 && rel(dash, r.kpi.revenue) < 0.005;
    return { pass: ok, value: { accuracyConsensus: H.r0(accCons, 3), accuracyWithApproved: H.r0(accAppr, 3), dashRevenueBn: H.r0(dash / 1e9, 1), flowRevenueBn: H.r0(r.kpi.revenue / 1e9, 1) } };
  } });

  // ---------- ۱۷: یک تابع ذخیره اطمینان (ماتریس سطح خدمت) ----------
  H.add({ id: 'T17', issue: 17, title: 'ذخیره اطمینان صفحه تأمین با ماتریس سطح خدمت ABC×XYZ تغییر کند (یک تابع)', run: async function () {
    var S = await H.enter('ZKM');
    var ss = function () { IBP.flow.invalidate(); return sum(IBP.supply.current().plan.rows, function (x) { return x.ss[1] * wt(x.product); }); };
    var a = ss();
    var m = {}; ['AX', 'AY', 'AZ', 'BX', 'BY', 'BZ', 'CX', 'CY', 'CZ'].forEach(function (k) { m[k] = 0.995; });
    S.saveSettings(Object.assign({}, S.settings(), { slMatrix: m }));
    var b = ss();
    return { pass: b > a * 1.2, value: { ssTonsDefault: H.r0(a, 1), ssTonsAt995: H.r0(b, 1) } };
  } });

  // ---------- ۱۸: بازنویسی دستی MPS در چرخه ----------
  H.add({ id: 'T18', issue: 18, title: 'بازنویسی دستی برنامه تولید (MPS) در چرخه IBP اعمال شود', run: async function () {
    var S = await H.enter('ZKM');
    var r = H.flow(), row = r.capacity.plan.rows.filter(function (x) { return x.production[2] > 10; })[0];
    var before = row.production[2];
    var ov = {}; ov[row.product.id] = {}; ov[row.product.id][r.periods[2]] = 0;
    S.setMeta('mpsOverrides', ov);
    var r2 = H.flow(), row2 = r2.capacity.plan.rows.filter(function (x) { return x.product.id === row.product.id; })[0];
    return { pass: row2.production[2] < 0.5, value: { product: row.product.code, before: H.r0(before), after: H.r0(row2.production[2]) } };
  } });

  // ---------- ۱۹: دوره بازبینی در ذخیره اطمینان مواد ----------
  H.add({ id: 'T19', issue: 19, title: 'ذخیره اطمینان مواد با زمان تأمین + دوره بازبینی (L+R)', run: async function () {
    var S = await H.enter('ZKM');
    var ssOf = function () { return sum(H.flow().mrp.rows.filter(function (x) { return !x.key && !x.semi; }), function (x) { return x.ss * (x.material.unitCost || 0); }); };
    S.saveSettings(Object.assign({}, S.settings(), { materialReviewDays: 1 }));
    var a = ssOf();
    S.saveSettings(Object.assign({}, S.settings(), { materialReviewDays: 90 }));
    var b = ssOf();
    return { pass: b > a * 1.15, value: { ssValueR1Bn: H.r0(a / 1e9, 2), ssValueR90Bn: H.r0(b / 1e9, 2) } };
  } });

  // ---------- ۲۰: MOQ حداقل است؛ مضرب سفارش جدا ----------
  H.add({ id: 'T20', issue: 20, title: 'MOQ حداقل سفارش است نه مضرب؛ مضرب سفارش جداگانه', run: async function () {
    var S = await H.enter('ZKM');
    var sugar = S.all('materials').filter(function (m) { return m.name === 'شکر'; })[0];
    var set = function (moq, mult) { S.replaceAll('materials', S.all('materials').map(function (m) { return m.id === sugar.id ? Object.assign({}, m, { moq: moq, orderMultiple: mult }) : m; })); return H.flow().mrp.rows.filter(function (x) { return x.material.id === sugar.id; })[0]; };
    var row = set(50000, 0);
    var orders = (row.planned || row.receipts).filter(function (q, t) { return q > 0 && !(row.firm && row.firm[t] > 0); });
    var notMultiple = orders.filter(function (q) { return Math.abs(q / 50000 - Math.round(q / 50000)) > 1e-6; }).length;
    var belowMoq = orders.filter(function (q) { return q < 50000 - 1e-6; }).length;
    var row2 = set(50000, 25000);
    var orders2 = (row2.planned || []).filter(function (q) { return q > 0; });
    var badMult = orders2.filter(function (q) { return Math.abs(q / 25000 - Math.round(q / 25000)) > 1e-6; }).length;
    return { pass: orders.length > 0 && notMultiple > 0 && belowMoq === 0 && orders2.length > 0 && badMult === 0,
      value: { orders: orders.length, ordersNotMultipleOfMoq: notMultiple, belowMoq: belowMoq, orderMultipleViolations: orders2.length ? badMult : 'n/a', firstOrderT: H.r0((orders[0] || 0) / 1000, 1) } };
  } });

  // ---------- ۲۱: طبقه‌بندی مواد پس از باز کردن کامل BOM ----------
  H.add({ id: 'T21', issue: 21, title: 'کلاس ABC ماده مبنا شامل مصرف از طریق ماده نیمه‌ساخته باشد', run: async function () {
    var S = await H.enter('ZKM');
    var mats = S.all('materials').filter(function (m) { return !m.isKey && !m.internalCompany; });
    // ارزان‌ترین ماده خریدنی
    var x = mats.slice().sort(function (a, b) { return (a.unitCost || 0) - (b.unitCost || 0); })[0];
    var semi = { id: S.uid(), code: 'SF-T21', name: 'نیمه‌ساخته آزمون', type: 'نیمه‌ساخته', uom: x.uom, unitCost: 0, supplierId: null, leadTimeDays: 2, madeFromId: x.id, madeFromRatio: 1 };
    S.replaceAll('materials', S.all('materials').concat([semi]));
    // مصرف بسیار زیاد ماده نیمه‌ساخته در همه محصولات (ارزش مصرف ماده مبنا بیشترین می‌شود)
    var top = S.all('materials').slice().sort(function (a, b) { return (b.unitCost || 0) - (a.unitCost || 0); })[0];
    var big = 1e13 / Math.max(1, x.unitCost || 1);
    var add = S.all('products').map(function (p) { return { id: S.uid(), productId: p.id, materialId: semi.id, qtyPer: big / 1e6, scrap: 0 }; });
    S.replaceAll('bom', S.all('bom').concat(add));
    var row = H.flow().mrp.rows.filter(function (r) { return r.material.id === x.id; })[0];
    return { pass: !!row && row.abc === 'A', value: { material: x.name, abc: row ? row.abc : null } };
  } });

  // ---------- ۲۲: چرخه عمر محصول ----------
  H.add({ id: 'T22', issue: 22, title: 'توقف محصول با انتقال به جانشین؛ محصول جدید پیش از معرفی صفر', run: async function () {
    var S = await H.enter('ZKM');
    var r = H.flow(), rows = r.demand.rows.filter(function (x) { return sum(x.final) > 0; });
    var a = rows[0], b = rows[1], cut = r.periods[3];
    var tailA = sum(a.final.slice(4)), totB = sum(b.final);
    var launchP = rows[2];
    S.replaceAll('products', S.all('products').map(function (p) {
      if (p.id === a.product.id) return Object.assign({}, p, { phaseOutDate: isoOf(cut, 28), successorId: b.product.id });
      if (p.id === launchP.product.id) return Object.assign({}, p, { launchDate: isoOf(r.periods[5], 1) });
      return p;
    }));
    var r2 = H.flow(), g = function (pid) { return r2.demand.rows.filter(function (x) { return x.product.id === pid; })[0]; };
    var a2 = g(a.product.id), b2 = g(b.product.id), l2 = g(launchP.product.id);
    var ok = sum(a2.final.slice(4)) < 0.5 && sum(b2.final) > totB + tailA * 0.9 && sum(l2.final.slice(0, 5)) < 0.5;
    return { pass: ok, value: { phasedTailBefore: H.r0(tailA), phasedTailAfter: H.r0(sum(a2.final.slice(4))), successorGain: H.r0(sum(b2.final) - totB), launchPreDemand: H.r0(sum(l2.final.slice(0, 5))) } };
  } });

  // ---------- ۲۳: فروش اصلاح‌شده و پرچم کمبود موجودی ----------
  H.add({ id: 'T23', issue: 23, title: 'ماه کمبود موجودی: فروش پایه اصلاح شود (نه فروش ثبت‌شده کم)', run: async function () {
    var S = await H.enter('ZKM');
    var cyc = IBP.analytics.ctx().cycle, per = IBP.jalali.addMonths(cyc, -3);
    var p = S.all('products').filter(function (x) { return x.active !== false; })[0];
    var before = IBP.forecast.buildInputs({ filter: function (x) { return x.id === p.id; } });
    var it = before.items[0], idx = before.hist.indexOf(per) - it.from, y0 = it.ctx.y[idx];
    S.replaceAll('salesActuals', S.all('salesActuals').map(function (s) { return s.productId === p.id && s.period === per ? Object.assign({}, s, { qty: Math.round(s.qty * 0.3), revenue: Math.round((s.revenue || 0) * 0.3), stockout: true }) : s; }));
    var after = IBP.forecast.buildInputs({ filter: function (x) { return x.id === p.id; } });
    var y1 = after.items[0].ctx.y[idx];
    return { pass: y1 > y0 * 0.6, value: { originalQty: H.r0(y0), stockoutRecorded: H.r0(y0 * 0.3), baselineUsed: H.r0(y1) } };
  } });

  // ---------- ۲۴: تورم بهای مواد در خرید و نقدینگی ----------
  H.add({ id: 'T24', issue: 24, title: 'تورم بهای مواد (costInflation) در ارزش خرید و جریان نقدینگی', run: async function () {
    var S = await H.enter('ZKM');
    var pay = function () { var c = H.flow().cash; return sum(c.outflow['پرداخت خرید مواد'] || []); };
    S.saveSettings(Object.assign({}, S.settings(), { costInflation: 0 }));
    var a = pay();
    S.saveSettings(Object.assign({}, S.settings(), { costInflation: 0.03 }));
    var b = pay();
    return { pass: b > a * 1.08, value: { purchasesBn_infl0: H.r0(a / 1e9, 1), purchasesBn_infl3pct: H.r0(b / 1e9, 1), increase: H.r0((b / a - 1) * 100, 1) + '%' } };
  } });

  // ---------- ۲۵: تقویم کاری ماهانه و ظرفیت انبار ----------
  H.add({ id: 'T25', issue: 25, title: 'روز کاری ماهانه در ظرفیت خطوط و هشدار ظرفیت انبار', run: async function () {
    var S = await H.enter('ZKM');
    var r = H.flow(), res = r.capacity.plan.resources[0], rid = res.resource.id, plant = res.resource.plantId, per = r.periods[2];
    var cal = (S.all('calendar') || []).filter(function (c) { return !(c.plantId === plant && c.period === per); });
    cal.push({ id: S.uid(), plantId: plant, period: per, workingDays: 0 });
    S.replaceAll('calendar', cal);
    S.replaceAll('warehouses', S.all('warehouses').map(function (w) { return Object.assign({}, w, { capacityTons: 1 }); }));
    var r2 = H.flow(), res2 = r2.capacity.plan.resources.filter(function (x) { return x.resource.id === rid; })[0];
    var hrs = res2.hours ? res2.hours[2] : null;
    var warn = (r2.warnings || []).filter(function (w) { return /ظرفیت انبار/.test(w.text || ''); }).length;
    return { pass: hrs !== null && hrs < 0.5 && warn > 0, value: { hoursBefore: H.r0(res.hours[2]), hoursWithZeroDays: hrs === null ? null : H.r0(hrs), storageWarnings: warn } };
  } });

  // ---------- ۲۶: کسری ماده کلیدی ماهانه، نه تجمعی ----------
  H.add({ id: 'T26', issue: 26, title: 'ZMC: کسری ماده کلیدی هر ماه جدا (جمع آن = کسری تجمعی پایانی)', run: async function () {
    var S = await H.enter('ZMC');
    S.replaceAll('materialPurchases', S.all('materialPurchases').map(function (x) { return Object.assign({}, x, { qty: Math.round((x.qty || 0) * 0.5) }); }));
    var r = H.flow(), out = {}, ok = true, any = false;
    // جدول ماده کلیدی: کسری هر ماه ≤ نیاز همان ماه (نه انباشته از ماه‌های قبل)؛ MRP: جمع ماهانه = کسری تجمعی
    (r.envelope.keys || []).forEach(function (k) {
      var s = sum(k.short), over = 0;
      k.short.forEach(function (v, t) { if (v > k.req[t] + 1) over++; });
      if (s > 0) any = true;
      if (over) ok = false;
      out[k.material.name] = { shortSumT: H.r0(s / 1000), monthsAboveNeed: over };
    });
    r.mrp.rows.filter(function (x) { return x.key; }).forEach(function (x) {
      var s = sum(x.short), cum = x.shortCum ? Math.max.apply(null, x.shortCum) : Math.max.apply(null, x.short);
      if (s > cum * 1.001 + 1) ok = false;
    });
    return { pass: ok && any, value: out };
  } });
})();
