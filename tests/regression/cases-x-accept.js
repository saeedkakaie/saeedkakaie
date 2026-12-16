/* آزمون‌های پذیرش A تا E */
(function () {
  var H = window.__H, sum = H.sum;
  function wt(p) { return (p.unitWeightKg || 0) / 1000; }
  function rel(a, b) { return Math.abs(a - b) / Math.max(1e-9, Math.abs(b)); }
  var MILLS = ['ARZ', 'MHS', 'ZNM', 'ROG'];

  // ---------- A: بدون گندم/ذرت ← تولید صفر ----------
  H.add({ id: 'A', issue: 'A', title: 'پذیرش A: ماده کلیدی صفر (گندم، ذرت، جوانه) ← تولید صفر در شرکت‌های فرایندی', run: async function () {
    var out = {}, ok = true;
    for (var i = 0; i < MILLS.length; i++) {
      var S = await H.enter(MILLS[i]);
      var keys = {}; S.all('materials').forEach(function (m) { if (m.isKey) keys[m.id] = true; });
      S.replaceAll('materialInventory', S.all('materialInventory').map(function (x) { return keys[x.materialId] ? Object.assign({}, x, { qty: 0, onOrder: 0 }) : x; }));
      S.replaceAll('materialPurchases', S.all('materialPurchases').filter(function (x) { return !keys[x.materialId]; }));
      var r = H.flow();
      // فرایندهایی که ورودی آن‌ها ماده کلیدی است (گندم، ذرت، جوانه) و کالاهای خروجی آن‌ها
      var kp = r.coproducts.processes.filter(function (p) { return keys[p.inputMaterialId]; });
      var outIds = {}; kp.forEach(function (p) { p.outputs.forEach(function (o) { outIds[o.productId] = true; }); });
      var prodT = sum(r.capacity.plan.rows.filter(function (x) { return outIds[x.product.id]; }), function (x) { return sum(x.production) * wt(x.product); });
      var copT = sum(kp, function (p) { return sum(p.inputKg); }) / 1000;
      var other = r.coproducts.processes.filter(function (p) { return !keys[p.inputMaterialId] && sum(p.inputKg) > 0; }).map(function (p) { return p.name; });
      out[MILLS[i]] = { keyProcesses: Object.keys(keys).length ? kp.length : 0, productionTons: H.r0(prodT, 1), keyInputTons: H.r0(copT, 1), otherProcessesRunning: other.join('، ') || '—' };
      if (prodT > 0.5 || copT > 0.5 || !Object.keys(keys).length) ok = false;
    }
    return { pass: ok, value: out };
  } });

  // ---------- B: تراز جرم ----------
  H.add({ id: 'B', issue: 'B', title: 'پذیرش B: تراز جرم (ورودی = خروجی اصلی + جانبی + افت؛ ورودی ≤ موجودی ماده)', run: async function () {
    var out = {}, ok = true;
    for (var i = 0; i < MILLS.length; i++) {
      var S = await H.enter(MILLS[i]);
      var r = H.flow(), inT = 0, outT = 0, lossT = 0, keyIn = 0, over = 0;
      var avail = {}; (r.envelope.keys || []).forEach(function (k) { avail[k.material.id] = (k.opening + sum(k.arrivals) + sum(k.onOrderArr || [])) / 1000; });
      r.coproducts.processes.forEach(function (p) {
        var pin = sum(p.inputKg) / 1000;
        inT += pin; lossT += sum(p.loss) / 1000;
        p.outputs.forEach(function (o) { outT += sum(o.qty) / 1000; });
        if (avail[p.inputMaterialId] !== undefined) { keyIn += pin; if (pin > avail[p.inputMaterialId] * 1.005) over++; }
      });
      var gap = inT > 0 ? rel(outT + lossT, inT) : 1;
      out[MILLS[i]] = { inputT: H.r0(inT), outputsT: H.r0(outT), lossT: H.r0(lossT), balanceGap: H.r0(gap * 100, 3) + '%', keyInputT: H.r0(keyIn), keyAvailableT: H.r0(sum(Object.keys(avail).map(function (k) { return avail[k]; }))) };
      if (!(inT > 0) || gap > 0.005 || over) ok = false;
    }
    return { pass: ok, value: out };
  } });

  // ---------- C: یک عدد در همه صفحه‌ها ----------
  H.add({ id: 'C', issue: 'C', title: 'پذیرش C: تن و درآمد برنامه در جریان، مالی، داشبورد و هلدینگ یکسان', run: async function () {
    var out = {}, ok = true, A = IBP.analytics;
    for (var i = 0; i < 6; i++) {
      var code = ['ZMC', 'ZKM', 'ARZ', 'ZNM', 'ROG', 'MHS'][i];
      await H.enter(code);
      await IBP.flow.approve('پذیرش C');
      var r = H.flow(), f = IBP.finance.current(), cyc = A.ctx().cycle;
      var dash = sum(r.periods, function (p) { return A.forecastTotal(p, undefined, cyc).revenue; });
      IBP.holding.saveSummary && await IBP.holding.saveSummary();
      var hs = (IBP.holding.current().summary || {}).plan || {};
      var sp = IBP.supply.current().plan;
      var spT = sum(sp.rows, function (x) { return sum(x.demand.map(function (d, t) { return Math.max(0, d - x.shortage[t]); })) * wt(x.product); });
      var row = { flowT: H.r0(r.kpi.feasibleTons), supplyT: H.r0(spT), financeT: H.r0(f.kpi.tons), flowRevBn: H.r0(r.kpi.revenue / 1e9, 1), financeRevBn: H.r0(f.kpi.revenue / 1e9, 1), dashRevBn: H.r0(dash / 1e9, 1), holdingRevBn: H.r0((hs.revenue || 0) / 1e9, 1) };
      out[code] = row;
      if (rel(spT, r.kpi.feasibleTons) > 0.005 || rel(f.kpi.tons, r.kpi.feasibleTons) > 0.005 || rel(f.kpi.revenue, r.kpi.revenue) > 0.005 || rel(dash, r.kpi.revenue) > 0.005 || rel(hs.revenue || 0, r.kpi.revenue) > 0.005) ok = false;
    }
    return { pass: ok, value: out };
  } });

  // ---------- D: زنجیره زرماکارون ← آرد زر ← زرماکارون ----------
  H.add({ id: 'D', issue: 'D', title: 'پذیرش D: نیاز آرد زرماکارون ← برنامه و تعهد آرد زر ← ورود آرد در زرماکارون', run: async function () {
    var S = await H.enter('ZMC');
    await IBP.flow.approve('پذیرش D');
    var req = IBP.flow.icRequests(H.flow()).byCompany.ARZ || {};
    var needT = sum(Object.keys(req).map(function (pc) { return sum(Object.keys(req[pc]).map(function (k) { return req[pc][k]; })); })) / 1000;
    S = await H.enter('ARZ');
    var icd = await IBP.flow.fetchIcDemand();
    var src = (icd.sources || []).filter(function (x) { return x.company === 'ZMC'; });
    var seenT = sum(src, function (x) { return x.tons; });
    await IBP.flow.approve('پذیرش D');
    var com = (S.meta('icCommitments') || {}).byBuyer || {}, cz = com.ZMC || {};
    var comT = sum(Object.keys(cz).map(function (pc) { var p = S.byCode('products', pc); return sum(Object.keys(cz[pc]).map(function (k) { return cz[pc][k]; })) * (p ? wt(p) : 0); }));
    S = await H.enter('ZMC', false);
    var got = (await IBP.flow.fetchIcSupply()).filter(function (d) { return /آرد زر/.test(d.company); });
    var gotT = sum(got, function (d) { return d.tons; });
    var po = S.all('materialPurchases').filter(function (x) { return /^IC-ARZ-/.test(x.poNumber || ''); }).length;
    var ok = needT > 0 && src.length > 0 && rel(seenT, needT) < 0.02 && comT <= needT * 1.001 + 1 && gotT > 0 && rel(gotT, comT) < 0.02 && po > 0;
    return { pass: ok, value: { zmcNeedT: H.r0(needT), arzSeesT: H.r0(seenT), arzCommitsT: H.r0(comT), zmcImportsT: H.r0(gotT), icPoRows: po } };
  } });

  // ---------- E: خروجی Excel ← پاک کردن ← ورود دوباره = همان داده ----------
  H.add({ id: 'E', issue: 'E', title: 'پذیرش E: خروجی Excel، پاک کردن و ورود دوباره ← همان داده', run: async function () {
    var S = await H.enter('ZKM'), SC = IBP.schema;
    function canon() {
      var res = {};
      SC.order().forEach(function (k) {
        var def = SC.entity(k);
        res[k] = S.all(k).map(function (r) {
          var o = {};
          def.fields.forEach(function (f) {
            var v = r[f.key];
            if (f.type === 'ref') { var t = v ? S.get(f.ref, v) : null; v = t ? (t.code || S.name(f.ref, v)) : null; }
            if (v === undefined || v === '') v = null;
            if (v === null && f.default !== undefined) v = f.default;   // خانه خالی = مقدار پیش‌فرض برنامه
            if (typeof v === 'number') v = Math.round(v * 1e6) / 1e6;
            o[f.key] = v;
          });
          return JSON.stringify(o);
        }).sort();
      });
      return res;
    }
    var before = canon();
    var wb = IBP.dataio.buildTemplate({ data: 'current' });
    var buf = await wb.xlsx.writeBuffer();
    await IBP.dataio.clearCompany();
    var emptied = SC.order().every(function (k) { return S.count(k) === 0; });
    var book = await IBP.excel.readFile(new File([buf], 'roundtrip.xlsx'));
    var P = IBP.dataio.plan(book.sheets);
    await IBP.dataio.apply(P, 'replace');
    var after = canon(), diff = {};
    SC.order().forEach(function (k) {
      var a = before[k], b = after[k], miss = a.filter(function (x) { return b.indexOf(x) < 0; }).length, extra = b.filter(function (x) { return a.indexOf(x) < 0; }).length;
      if (miss || extra || a.length !== b.length) diff[k] = { before: a.length, after: b.length, missing: miss, extra: extra, sample: a.filter(function (x) { return b.indexOf(x) < 0; })[0] };
    });
    var total = sum(SC.order().map(function (k) { return before[k].length; }));
    return { pass: emptied && P.errorsTotal === 0 && !Object.keys(diff).length, value: { records: total, importErrors: P.errorsTotal, differingEntities: Object.keys(diff).length, diff: diff } };
  } });
})();
