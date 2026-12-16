/* اولویت ۱: ایرادهایی که برنامه تولید یا خرید را اشتباه می‌کنند (ایراد ۱ تا ۱۴) */
(function (H) {
  var sum = H.sum;
  function wt(p) { return (p.unitWeightKg || 0) / 1000; }
  function keyMats(S) { return S.all('materials').filter(function (m) { return m.isKey; }); }
  /** صفر کردن موجودی، سفارش در راه و برنامه ورود مواد (همه یا فهرست) */
  function zeroMaterials(S, ids) {
    var ok = function (id) { return !ids || ids.indexOf(id) >= 0; };
    S.replaceAll('materialInventory', S.all('materialInventory').map(function (x) { return ok(x.materialId) ? Object.assign({}, x, { qty: 0, onOrder: 0 }) : x; }));
    S.replaceAll('materialPurchases', S.all('materialPurchases').filter(function (x) { return !ok(x.materialId); }));
  }
  function prodTons(r) { return sum(r.capacity.plan.rows, function (x) { return sum(x.production) * wt(x.product); }); }

  // ---------- ۱: هم‌محصولی و جدول بازدهی ----------
  H.add({ id: 'T1a', issue: 1, title: 'ARZ: گندم صفر ← همه خروجی‌ها (آرد و سبوس) صفر', run: async function () {
    var S = await H.enter('ARZ');
    zeroMaterials(S, keyMats(S).map(function (m) { return m.id; }));
    var r = H.flow();
    var byp = sum(r.capacity.plan.rows.filter(function (x) { return /سبوس|نخاله/.test(x.product.name); }), function (x) { return sum(x.production) * wt(x.product); });
    var t = prodTons(r);
    return { pass: t < 0.5, value: { productionTons: H.r0(t), byproductTons: H.r0(byp) } };
  } });
  H.add({ id: 'T1b', issue: 1, title: 'جدول بازدهی فرایند (processYields) و موازنه جرم ماهانه ≤ ۰٫۱٪', run: async function () {
    var out = {}, pass = true;
    for (var code of ['ARZ', 'MHS', 'ZNM', 'ROG']) {
      var S = await H.enter(code);
      var py = S.all('processYields') || [];
      var r = H.flow();
      var cp = r.coproducts;
      if (!py.length || !cp || !cp.processes) { out[code] = 'no yield table'; pass = false; continue; }
      var worst = 0;
      cp.processes.forEach(function (p) {
        p.input.forEach(function (inp, t) {
          if (inp <= 0) return;
          var outs = sum(p.outputs, function (o) { return o.qty[t]; }) + (p.loss ? p.loss[t] : 0);
          worst = Math.max(worst, Math.abs(inp - outs) / inp);
        });
      });
      var shares = {};
      // سهم خروجی اصلی برای همه ردیف‌های اصلی یک فرایند مشترک است (یک بار شمرده می‌شود)؛ جانبی و افت جمع می‌شوند
      var mainSeen = {};
      py.forEach(function (y) {
        var k = y.process + '|' + (y.recipe || '') + '|' + y.inputMaterialId;
        if (y.kind === 'اصلی') { if (mainSeen[k]) return; mainSeen[k] = true; }
        shares[k] = (shares[k] || 0) + (y.share || 0);
      });
      var badSum = Object.keys(shares).filter(function (k) { return Math.abs(shares[k] - 1) > 1e-6; }).length;
      out[code] = { worstImbalance: H.r0(worst * 100, 4) + '%', badShareSums: badSum, processes: cp.processes.length };
      if (worst > 0.001 || badSum) pass = false;
    }
    return { pass: pass, value: out };
  } });
  H.add({ id: 'T1c', issue: 1, title: 'ظرفیت آسیاب بر اساس تن ورودی در ساعت؛ مازاد/کسری محصول جانبی نمایش داده شود', run: async function () {
    var S = await H.enter('ARZ');
    var mills = S.all('resources').filter(function (x) { return x.inputTonsPerHour > 0; });
    var r = H.flow();
    var bal = r.coproducts && r.coproducts.byproducts;
    return { pass: mills.length > 0 && !!bal && bal.length > 0 && bal.every(function (b) { return b.supply && b.demand && b.balance; }),
      value: { millsWithInputRate: mills.length, byproductRows: bal ? bal.length : 0 } };
  } });

  // ---------- ۲: کمبود مواد غیرکلیدی باید تولید را محدود کند ----------
  H.add({ id: 'T2', issue: 2, title: 'ZKM: همه مواد صفر و زمان تأمین ۹۵ روز ← تولید پیش از رسیدن صفر', run: async function () {
    var S = await H.enter('ZKM');
    zeroMaterials(S);
    S.replaceAll('materials', S.all('materials').map(function (m) { return Object.assign({}, m, { leadTimeDays: 95 }); }));
    var r = H.flow();
    var early = sum(r.capacity.plan.rows, function (x) { return (x.production[0] + x.production[1] + x.production[2]) * wt(x.product); });
    var bn = r.capacity.bottlenecks || r.capacity.materialGate;
    return { pass: early < 0.5 && !!bn, value: { tonsBeforeArrival: H.r0(early, 1), bottleneckShown: !!bn } };
  } });
  H.add({ id: 'T2b', issue: 2, title: 'حالت «خرید فوری» اختیاری: با فعال‌سازی، محدودیت مواد غیرکلیدی برداشته شود', run: async function () {
    var S = await H.enter('ZKM');
    zeroMaterials(S);
    S.replaceAll('materials', S.all('materials').map(function (m) { return Object.assign({}, m, { leadTimeDays: 95 }); }));
    S.saveSettings(Object.assign({}, S.settings(), { immediatePurchase: true }));
    var r = H.flow();
    var early = sum(r.capacity.plan.rows, function (x) { return x.production[0] * wt(x.product); });
    return { pass: early > 1, value: { month1Tons: H.r0(early) } };
  } });

  // ---------- ۳: باگ ترتیب ABC ----------
  H.add({ id: 'T3', issue: 3, title: 'سیاست ABC: کلاس A پیش از B و C؛ هم‌کلاس‌ها بر اساس قیمت/حاشیه هر کیلو', run: async function () {
    var S = await H.enter('ZMC');
    S.saveSettings(Object.assign({}, S.settings(), { allocPolicy: 'abc' }));
    // کمبود ماده کلیدی: نصف برنامه ورود
    S.replaceAll('materialPurchases', S.all('materialPurchases').map(function (x) { return Object.assign({}, x, { qty: Math.round((x.qty || 0) * 0.5) }); }));
    var r = H.flow(), cls = r.classes, rk = { A: 0, B: 1, C: 2 };
    var viol = 0, checked = 0, detail = [];
    r.periods.forEach(function (_, t) {
      var rows = r.demand.rows.filter(function (x) { return x.prodNeed && x.prodNeed[t] > 0; });
      rows.forEach(function (hi) {
        var short = hi.prodNeed[t] - (hi.alloc ? hi.alloc[t] : 0);
        if (short * wt(hi.product) < 0.5) return;
        checked++;
        var chi = rk[(cls.get(hi.product.id) || {}).abc]; if (chi === undefined) chi = 2;
        // فقط محصولاتی که برای همان ماده کلیدی کمیاب رقابت می‌کنند مقایسه می‌شوند
        // ماده کلیدی محدودکننده همان ماه (مصرف ≈ مقدار قابل مصرف)
        var binding = {};
        ((r.envelope && r.envelope.keys) || []).forEach(function (k) { if (k.material && k.usable && k.usable[t] - (k.allocDemand || k.used)[t] < (k.usable[t] * 0.01 + 1)) binding[k.material.id] = true; });
        var kh = Object.keys(hi.keyCoef || {}).filter(function (k) { return hi.keyCoef[k] > 0 && (binding[k] || !Object.keys(binding).length); });
        rows.forEach(function (lo) {
          var clo = rk[(cls.get(lo.product.id) || {}).abc]; if (clo === undefined) clo = 2;
          var shared = !hi.keyCoef || kh.some(function (k) { return lo.keyCoef && lo.keyCoef[k] > 0; });
          if (shared && clo > chi && lo.alloc && lo.alloc[t] * wt(lo.product) > 0.5) { viol++; if (viol <= 3) detail.push([t, hi.product.code, chi, lo.product.code, clo, H.r0(short), H.r0(lo.alloc[t])]); }
        });
      });
    });
    return { pass: checked > 0 && viol === 0, value: { shortProductMonths: checked, lowerClassServedFirst: viol, sample: detail } };
  } });

  // ---------- ۴: نیاز درون‌گروهی بدون محدودیت ----------
  H.add({ id: 'T4', issue: 4, title: 'ZMC: نصف شدن ورود آرد، نیاز منتشرشده به آرد زر را کم نکند', run: async function () {
    var S = await H.enter('ZMC');
    var pub = function () { var q = IBP.flow.icRequests(H.flow()); var a = q.byCompany.ARZ || {}; return sum(Object.keys(a), function (pc) { return sum(Object.keys(a[pc]).map(function (k) { return a[pc][k]; })); }) / 1000; };
    var before = pub();
    S.replaceAll('materialPurchases', S.all('materialPurchases').map(function (x) { return Object.assign({}, x, { qty: Math.round((x.qty || 0) * 0.5) }); }));
    var after = pub();
    var q = IBP.flow.icRequests(H.flow());
    return { pass: Math.abs(before - after) < 1 && !!q.approved, value: { fullTons: H.r0(before), halfFlourTons: H.r0(after), dropTons: H.r0(before - after), approvedPublished: !!q.approved } };
  } });

  // ---------- ۵: سهم تعهدشده درون‌گروهی ----------
  H.add({ id: 'T5', issue: 5, title: 'دو خریدار یک کالا: هر خریدار فقط سهم خود را ببیند؛ جمع سهم‌ها ≤ برنامه تأمین‌کننده', run: async function () {
    function needOf() { var q = IBP.flow.icRequests(H.flow()).byCompany.ARZ || {}, a = q['ICF-101'] || {}; return sum(Object.keys(a).map(function (k) { return a[k]; })) / 1000; }
    var S = await H.enter('ZMC');
    await IBP.flow.approve();
    var needZMC = needOf();
    S = await H.enter('ZKM');
    // آرد قنادی زرکام هم از همان کالای ICF-101 آرد زر تأمین شود (دو خریدار برای یک کالا)
    S.replaceAll('materials', S.all('materials').map(function (m) { return m.internalProductCode === 'ICF-102' ? Object.assign({}, m, { internalProductCode: 'ICF-101' }) : m; }));
    await IBP.flow.approve();
    var needZKM = needOf();
    S = await H.enter('ARZ');
    await IBP.flow.fetchIcDemand();
    await IBP.flow.approve();
    var ra = H.flow(), icf = S.byCode('products', 'ICF-101');
    var planTons = sum(ra.demand.rows.filter(function (x) { return x.product.id === icf.id; }), function (x) { return sum(x.feasible) * wt(x.product); });
    await H.enter('ZMC', false);
    var gotZMC = sum((await IBP.flow.fetchIcSupply()).filter(function (d) { return /آرد زر/.test(d.company); }), function (d) { return d.tons; });
    await H.enter('ZKM', false);
    var gotZKM = sum((await IBP.flow.fetchIcSupply()).filter(function (d) { return /آرد زر/.test(d.company); }), function (d) { return d.tons; });
    var pass = gotZMC <= needZMC + 1 && gotZKM <= needZKM + 1 && gotZMC + gotZKM <= planTons + 1;
    return { pass: pass, value: { needZMC: H.r0(needZMC), needZKM: H.r0(needZKM), supplierPlan: H.r0(planTons), importedZMC: H.r0(gotZMC), importedZKM: H.r0(gotZKM), excessT: H.r0(gotZMC + gotZKM - planTons) } };
  } });

  // ---------- ۶: مواد درون‌گروهی برای شرکت تقاضامحور هم محدودکننده ----------
  H.add({ id: 'T6', issue: 6, title: 'ZKM (تقاضامحور): تعهد کم گلوکز زرنام تولید تافی را محدود کند', run: async function () {
    var S = await H.enter('ZKM');
    var g = S.all('materials').filter(function (m) { return m.internalProductCode === 'ICZ-101'; })[0];
    S.replaceAll('materialInventory', S.all('materialInventory').map(function (x) { return x.materialId === g.id ? Object.assign({}, x, { qty: 0, onOrder: 0 }) : x; }));
    var per = J0(); var rows = S.all('materialPurchases').filter(function (x) { return x.materialId !== g.id; });
    per.forEach(function (p) { rows.push({ id: S.uid(), materialId: g.id, period: p, qty: 10000, status: 'قطعی' }); });
    S.replaceAll('materialPurchases', rows);
    var r = H.flow();
    var use = 0;
    S.all('bom').filter(function (b) { return b.materialId === g.id; }).forEach(function (b) {
      var row = r.capacity.plan.rows.filter(function (x) { return x.product.id === b.productId; })[0];
      if (row) use += sum(row.production) * b.qtyPer * (1 + (b.scrap || 0));
    });
    return { pass: use <= 12 * 10000 * 1.001, value: { glucoseNeededKg: Math.round(use), committedKg: 120000 } };
    function J0() { return IBP.jalali.range(IBP.analytics.ctx().cycle, 12); }
  } });

  // ---------- ۷: ردیف‌های سفارش‌شده/قطعی برای همه مواد ----------
  H.add({ id: 'T7', issue: 7, title: 'ZKM شکر: ۱۲ × ۵۰۰ تن سفارش‌شده، پیشنهاد MRP را کم کند', run: async function () {
    var S = await H.enter('ZKM');
    var sugar = S.all('materials').filter(function (m) { return m.name === 'شکر'; })[0];
    var planned = function () { var row = H.flow().mrp.rows.filter(function (x) { return x.material.id === sugar.id; })[0]; return sum(row.planned || row.receipts) / 1000; };
    var before = planned();
    var per = IBP.jalali.range(IBP.analytics.ctx().cycle, 12);
    S.replaceAll('materialPurchases', S.all('materialPurchases').concat(per.map(function (p) { return { id: S.uid(), materialId: sugar.id, period: p, qty: 500000, status: 'سفارش‌شده' }; })));
    var after = planned();
    return { pass: after < before - 100 || (before < 1 && after < 1), value: { suggestedTonsBefore: H.r0(before), suggestedTonsAfter: H.r0(after) } };
  } });

  // ---------- ۸: سفارش در راه = ردیف با شماره سفارش؛ بدون شمارش دوباره ----------
  H.add({ id: 'T8', issue: 8, title: 'سفارش در راه و ردیف «سفارش‌شده» همان سفارش دوبار شمرده نشود', run: async function () {
    var S = await H.enter('ZMC');
    var k = keyMats(S)[0];
    var lines = S.all('materialPurchases').filter(function (x) { return x.materialId === k.id && x.status === 'سفارش‌شده'; });
    var ordered = sum(lines, function (x) { return x.qty; });
    S.replaceAll('materialInventory', S.all('materialInventory').map(function (x) { return x.materialId === k.id ? Object.assign({}, x, { onOrder: ordered }) : x; }));
    var r = H.flow(), K = r.envelope.keys.filter(function (x) { return x.material.id === k.id; })[0];
    var counted = K.onOrder + sum(K.arrivals);
    var truth = sum(S.all('materialPurchases').filter(function (x) { return x.materialId === k.id && r.periods.indexOf(x.period) >= 0; }), function (x) { return x.qty; });
    var hasPO = !!IBP.schema.ENTITIES.materialPurchases.fields.filter(function (f) { return f.key === 'poNumber'; }).length;
    return { pass: Math.abs(counted - truth) < 1 && hasPO, value: { countedTons: H.r0(counted / 1000), actualTons: H.r0(truth / 1000), poNumberField: hasPO } };
  } });

  // ---------- ۹: ذخیره اطمینان محصول در سقف ماده کلیدی ----------
  H.add({ id: 'T9', issue: 9, title: 'ZNM: مصرف ذرت در MRP ≤ ذرت موجود و تخصیص‌یافته (هر ماه، تجمعی)', run: async function () {
    var S = await H.enter('ZNM');
    var r = H.flow(), out = {}, pass = true;
    r.envelope.keys.forEach(function (K) {
      var row = r.mrp.rows.filter(function (x) { return x.material.id === K.material.id; })[0];
      var cumG = 0, cumA = K.opening + (K.onOrder || 0), worst = 0;
      r.periods.forEach(function (_, t) { cumG += row.gross[t]; cumA += K.arrivals[t]; worst = Math.max(worst, cumG - cumA); });
      out[K.material.name] = { mrpUseT: H.r0(sum(row.gross) / 1000), allocatedT: H.r0(sum(K.used) / 1000), availableT: H.r0((K.opening + (K.onOrder || 0) + sum(K.arrivals)) / 1000), worstOverT: H.r0(worst / 1000) };
      if (worst > 1000 || sum(row.gross) > sum(K.used) * 1.001 + 1000) pass = false;
    });
    return { pass: pass, value: out };
  } });

  // ---------- ۱۰: تاریخ موجودی (asOf) ----------
  H.add({ id: 'T10', issue: 10, title: 'موجودی وسط ماه: فقط تقاضای باقی‌مانده ماه جاری؛ هشدار تاریخ متفاوت', run: async function () {
    var S = await H.enter('ZKM');
    var cyc = IBP.analytics.ctx().cycle, y = Math.floor(cyc / 100), m = cyc % 100;
    var g = IBP.jalali.toGregorian(y, m, 16), mid = g.gy + '-' + String(g.gm).padStart(2, '0') + '-' + String(g.gd).padStart(2, '0');
    var invs = S.all('inventory');
    S.replaceAll('inventory', invs.map(function (x, i) { return Object.assign({}, x, { asOf: i === 0 ? null : mid }); }));
    var r = H.flow();
    var full = sum(r.demand.rows, function (x) { return x.final[0] * wt(x.product); });
    var planned = sum(r.capacity.plan.rows, function (x) { return x.demand[0] * wt(x.product); });
    var warn = (r.warnings || []).filter(function (w) { return /تاریخ موجودی/.test(w.text || w); }).length;
    return { pass: planned < full * 0.6 && warn > 0, value: { month1FullTons: H.r0(full), month1PlannedTons: H.r0(planned), asOfWarnings: warn } };
  } });

  // ---------- ۱۱: زمان راه‌اندازی در ظرفیت ----------
  H.add({ id: 'T11', issue: 11, title: 'ساعت راه‌اندازی (setup) در بار خطوط حساب شود', run: async function () {
    var S = await H.enter('ZKM');
    var r = H.flow(), route = {};
    S.all('routings').forEach(function (x) { route[x.productId + '|' + x.resourceId] = x; });
    var run = 0, setup = 0, booked = 0;
    r.capacity.plan.resources.forEach(function (res) {
      booked += sum(res.hours);
      Object.keys(res.byProduct).forEach(function (pid) { /* ساعت خالص */ });
    });
    r.capacity.plan.rows.forEach(function (x) { x.production.forEach(function (q, t) { if (q > 0) { var rt = S.all('routings').filter(function (z) { return z.productId === x.product.id; }).sort(function (a, b) { return (a.priority || 1) - (b.priority || 1); })[0]; if (rt) { run += q / rt.unitsPerHour; setup += rt.setupHours || 0; } } }); });
    return { pass: booked >= run + setup * 0.5, value: { runHours: H.r0(run), setupHours: H.r0(setup), bookedHours: H.r0(booked) } };
  } });

  // ---------- ۱۲: دو مرحله‌ای: اول تقاضا، بعد ذخیره اطمینان ----------
  H.add({ id: 'T12', issue: 12, title: 'ZKM: ساخت ذخیره اطمینان نباید کمبود تقاضا ایجاد کند', run: async function () {
    var S = await H.enter('ZKM');
    var r = H.flow();
    var withSS = sum(r.capacity.plan.rows, function (x) { return sum(x.shortage) * wt(x.product); });
    var map = new Map(); r.demand.rows.forEach(function (x) { map.set(x.product.id, x.approved); });
    var zero = function (p, d) { return d.map(function () { return 0; }); };
    if (IBP.flow.ssFunction) {
      // هر دو سناریو با یک ورودی (بدون محدودیت مواد) تا فقط اثر ذخیره اطمینان سنجیده شود
      var a = IBP.supply.scenario({ months: 12, demandMap: map, ssFn: IBP.flow.ssFunction() });
      withSS = sum(a.plan.rows, function (x) { return sum(x.shortage) * wt(x.product); });
    }
    var noSS = IBP.supply.scenario({ months: 12, demandMap: map, ssFn: zero });
    var base = sum(noSS.plan.rows, function (x) { return sum(x.shortage) * wt(x.product); });
    return { pass: withSS <= base + 0.5, value: { shortageWithSS_t: H.r0(withSS, 1), shortageWithoutSS_t: H.r0(base, 1) } };
  } });

  // ---------- ۱۳: نتیجه غیربهینه موتور پایتون ذخیره نشود ----------
  H.add({ id: 'T13', issue: 13, title: 'پاسخ «failed» موتور: ذخیره نشود، خطا نشان داده شود، برنامه محلی', run: async function () {
    var S = await H.enter('ZKM');
    var E = IBP.engine, on = E.online, call = E.call;
    E.online = function () { return true; };
    E.call = function () { return Promise.resolve({ status: 'failed', message: 'infeasible', allocations: [], objective: null, seconds: 0.1 }); };
    var res;
    try { res = await IBP.supply.optimize(); } finally { E.online = on; E.call = call; }
    var saved = S.meta('supplyRun');
    var prod = sum(IBP.supply.current().plan.rows, function (x) { return sum(x.production); });
    return { pass: !saved && res.engine === 'local' && !!res.error && prod > 0, value: { savedRun: !!saved, engine: res.engine, error: res.error || null } };
  } });

  // ---------- ۱۴: اثر انگشت ورودی‌ها برای نتیجه بهینه‌سازی ----------
  H.add({ id: 'T14', issue: 14, title: 'نتیجه ذخیره‌شده پایتون پس از تغییر داده کنار گذاشته شود (اثر انگشت)', run: async function () {
    var S = await H.enter('ZKM');
    var E = IBP.engine, on = E.online, call = E.call;
    E.online = function () { return true; };
    E.call = function (path, payload) {
      var allocs = [];
      payload.products.forEach(function (p) { if (p.routes[0]) p.demand.forEach(function (d, t) { if (d > 0) allocs.push({ productId: p.id, resourceId: p.routes[0].resourceId, t: t, qty: 1, kind: 'primary' }); }); });
      return Promise.resolve({ status: 'optimal', objective: 1, seconds: 0.1, allocations: allocs });
    };
    try { await IBP.supply.optimize(); } finally { E.online = on; E.call = call; }
    var usedBefore = IBP.supply.current().plan.engine;
    var inv = S.all('inventory'); S.update('inventory', inv[0].id, { qty: (inv[0].qty || 0) + 12345 });
    var usedAfter = IBP.supply.current().plan.engine;
    var fp = !!(S.meta('supplyRun') || {}).fingerprint;
    return { pass: usedBefore === 'python' && usedAfter !== 'python' && fp, value: { beforeChange: usedBefore, afterChange: usedAfter, fingerprint: fp } };
  } });
})(window.__H);
