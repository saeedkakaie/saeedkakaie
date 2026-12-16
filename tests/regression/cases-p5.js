/* آزمون‌های ایرادهای ۳۵ تا ۴۶ (سرور، نسخه‌بندی تأیید، و موارد اولویت ۶) */
(function () {
  var H = window.__H, sum = H.sum;
  function rel(a, b) { return Math.abs(a - b) / Math.max(1e-9, Math.abs(b)); }
  async function reenter(code) { var c = IBP.holding.byCode(code); await IBP.holding.enter(c.id); IBP.flow.invalidate(); return IBP.store; }

  // ---------- ۳۵: رد تغییر توسط سرور ← صفحه به داده سرور برگردد ----------
  H.add({ id: 'T35', issue: 35, title: 'سرور نوشتن را رد کند (۴۰۳) ← داده صفحه به داده سرور برگردد', run: async function () {
    var S = await H.enter('ZMC');
    var snap = S.exportAll(), p0 = S.all('products')[0], before = p0.unitPrice;
    function Fake() { this.kind = 'server'; this.name = 'fake'; this.code = 'ZMC'; }
    Fake.prototype.open = function () { return Promise.resolve(); };
    Fake.prototype.close = function () {};
    Fake.prototype.loadAll = function () { return Promise.resolve({ records: JSON.parse(JSON.stringify(snap.records || snap.data || {})), meta: JSON.parse(JSON.stringify(snap.meta || {})) }); };
    Fake.prototype.put = Fake.prototype.remove = Fake.prototype.clearEntity = Fake.prototype.setMeta = Fake.prototype.clearAll = function () {
      var e = new Error('اجازه ویرایش ندارید'); e.status = 403; return Promise.reject(e);
    };
    var reverted = null;
    try {
      await S.init(new Fake());
      S.update('products', p0.id, { unitPrice: before * 3 });
      var shown = S.get('products', p0.id).unitPrice;
      await S.flush();
      for (var i = 0; i < 20 && S.get('products', p0.id).unitPrice !== before; i++) await new Promise(function (r) { setTimeout(r, 50); });
      reverted = S.get('products', p0.id).unitPrice;
      return { pass: shown === before * 3 && reverted === before, value: { priceBefore: before, shownAfterEdit: shown, afterServer403: reverted } };
    } finally { await reenter('ZMC'); }
  } });

  // ---------- ۳۷: نسخه‌بندی تأیید با تاریخچه و مقایسه ----------
  H.add({ id: 'T37', issue: 37, title: 'تأیید دوباره نسخه جدید بسازد؛ تاریخچه و مقایسه دو نسخه موجود باشد', run: async function () {
    var S = await H.enter('ZMC');
    if (!IBP.flow.approvalHistory) { await IBP.flow.approve('نخست'); await IBP.flow.approve('دوم'); return { pass: false, value: { history: 'ندارد', approvalKept: !!S.meta('flowApproval') } }; }
    await IBP.flow.approve('نسخه نخست');
    var p = S.all('products').filter(function (x) { return !IBP.pc.isByproduct(x.id); })[0];
    var cyc = IBP.analytics.ctx().cycle;
    S.insert('demandInputs', { role: 'مدیر فروش', productId: p.id, startPeriod: cyc, endPeriod: IBP.jalali.addMonths(cyc, 5), method: 'درصد تغییر', value: 0.3, active: true });
    IBP.flow.invalidate();
    await IBP.flow.approve('افزایش فروش');
    var hist = IBP.flow.approvalHistory();
    var diff = hist.length >= 2 ? IBP.flow.compareApprovals(hist[hist.length - 2], hist[hist.length - 1]) : [];
    var ok = hist.length >= 2 && hist[hist.length - 1].no === hist[hist.length - 2].no + 1 && hist[hist.length - 1].reason === 'افزایش فروش' && diff.length > 0;
    return { pass: ok, value: { versions: hist.length, lastNo: hist.length && hist[hist.length - 1].no, changedProducts: diff.length, topDiffTons: diff[0] ? H.r0(diff[0].diff) : 0 } };
  } });

  // ---------- ۳۸: میانگین تخفیف وزنی بر اساس درآمد ----------
  H.add({ id: 'T38', issue: 38, title: 'میانگین تخفیف کانال‌ها وزنی بر اساس درآمد (نه تعداد مشتری)', run: async function () {
    var S = await H.enter('ZMC'), A = IBP.analytics, cyc = A.ctx().cycle, from = IBP.jalali.addMonths(cyc, -12);
    var cust = {}; S.all('customers').forEach(function (c) { cust[c.id] = c.channelId; });
    var rev = {}, cnt = {};
    S.all('customers').forEach(function (c) { cnt[c.channelId] = (cnt[c.channelId] || 0) + 1; });
    S.all('salesActuals').forEach(function (x) { if (x.period >= from && x.period < cyc && cust[x.customerId]) rev[cust[x.customerId]] = (rev[cust[x.customerId]] || 0) + (x.revenue || 0); });
    var wavg = function (w) { var t = 0, s = 0; S.all('channels').forEach(function (c) { t += (w[c.id] || 0); s += (w[c.id] || 0) * (c.discount || 0); }); return t ? s / t : 0; };
    S.touch && S.touch();
    var got = A.avgDiscount();
    return { pass: Math.abs(got - wavg(rev)) < 1e-6, value: { appValue: H.r0(got * 100, 2) + '%', revenueWeighted: H.r0(wavg(rev) * 100, 2) + '%', customerCountWeighted: H.r0(wavg(cnt) * 100, 2) + '%' } };
  } });

  // ---------- ۳۹: ماده آزادشده به‌خاطر ظرفیت دوباره تخصیص یابد ----------
  H.add({ id: 'T39', issue: 39, title: 'ماده کلیدی آزادشده به‌خاطر محدودیت خط، به محصولات دیگر برسد', run: async function () {
    var S = await H.enter('ZMC');
    // کمبود ماده کلیدی: نیمی از ورود برنامه‌ای مواد کلیدی حذف می‌شود تا محصولات کسری داشته باشند
    var keyIds = {}; S.all('materials').forEach(function (m) { if (m.isKey || m.key || m.keyMaterial) keyIds[m.id] = true; });
    S.replaceAll('materialPurchases', S.all('materialPurchases').map(function (x) { return keyIds[x.materialId] ? Object.assign({}, x, { qty: x.qty * 0.4 }) : x; }));
    var r0 = H.flow();
    var top = r0.demand.rows.filter(function (r) { return sum(r.alloc) > 0; }).sort(function (a, b) { return sum(b.alloc) - sum(a.alloc); })[0];
    var rt = S.all('routings').filter(function (x) { return x.productId === top.product.id; }).sort(function (a, b) { return (a.priority || 1) - (b.priority || 1); })[0];
    S.update('resources', rt.resourceId, { efficiency: 0.02 });
    var r1 = H.flow();
    var others = function (r) { return sum(r.demand.rows.filter(function (x) { return x.product.id !== top.product.id && !S.all('routings').some(function (q) { return q.productId === x.product.id && q.resourceId === rt.resourceId; }); }), function (x) { return sum(x.cut) * (x.product.unitWeightKg || 0) / 1000; }); };
    var cut0 = others(r0), cut1 = others(r1);
    return { pass: cut0 > 1 && cut1 < cut0 - 1 && r1.iterations > 1, value: { otherProductsCutTons_before: H.r0(cut0), afterLineLimit: H.r0(cut1), iterations: r1.iterations } };
  } });

  // ---------- ۴۰: مانده ابتدای دوره: هشدار و برگه Excel ----------
  H.add({ id: 'T40', issue: 40, title: 'مانده ابتدای دوره: هشدار در نبود آن، برگه در الگوی Excel و اثر در نقدینگی', run: async function () {
    var S = await H.enter('ZMC');
    var st0 = S.settings(), keep = { openingCash: st0.openingCash, openingAR: st0.openingAR, openingAP: st0.openingAP };
    S.replaceAll('openingBalances', []); S.saveSettings({ openingCash: null, openingAR: null, openingAP: null });
    var r0 = H.flow(), warn = r0.warnings.some(function (w) { return /مانده ابتدای دوره/.test(w.text); });
    var wb = IBP.dataio.buildTemplate({ data: 'current' }), lbl = IBP.schema.entity('openingBalances') ? IBP.schema.entity('openingBalances').label : '—';
    var hasSheet = wb.worksheets.some(function (ws) { return ws.name.indexOf(lbl.slice(0, 20)) === 0; });
    S.replaceAll('openingBalances', [['موجودی نقد', 1e10], ['مطالبات از مشتریان', 5e10], ['بدهی به تأمین‌کنندگان', 2e10]].map(function (x) { return { id: S.uid(), item: x[0], amount: x[1] }; }));
    var r1 = H.flow(), warn1 = r1.warnings.some(function (w) { return /مانده ابتدای دوره/.test(w.text); });
    S.saveSettings(keep);
    return { pass: warn && !warn1 && hasSheet, value: { warningWithout: warn, warningWith: warn1, excelSheet: hasSheet } };
  } });

  // ---------- ۴۱: شکست در میانه ورود داده ← بازگشت کامل ----------
  H.add({ id: 'T41', issue: 41, title: 'خطا در میانه ورود داده: هیچ بخشی نیمه‌کاره نماند (بازگشت کامل)', run: async function () {
    var S = await H.enter('ZMC'), p = S.all('products')[0], c = S.all('customers')[0];
    var nSales = S.count('salesActuals'), price = p.unitPrice;
    var P = IBP.dataio.plan([
      { name: IBP.schema.entity('products').label, rows: [['کد کالا', 'نام محصول', 'خانواده', 'کارخانه تولیدکننده', 'قیمت فروش واحد', 'بهای تمام‌شده واحد'], [p.code, p.name, S.name('families', p.familyId), S.get('plants', p.plantId).code, price * 2, p.unitCost]] },
      { name: IBP.schema.entity('salesActuals').label, rows: [['دوره', 'محصول', 'مشتری', 'مقدار', 'مبلغ فروش'], ['1390/01', p.code, c.code, 10, 1000]] }
    ]);
    var orig = S.bulkUpsert, orig2 = S.replaceAll, calls = 0, err = null;
    var boom = function (ent) { if (ent === 'salesActuals') throw new Error('خطای ساختگی ذخیره'); return (ent === 'salesActuals' ? null : this.__o.apply(S, arguments)); };
    S.bulkUpsert = function (ent) { calls++; if (ent === 'salesActuals') throw new Error('خطای ساختگی ذخیره'); return orig.apply(S, arguments); };
    try { await IBP.dataio.apply(P, 'merge'); } catch (e) { err = e.message; } finally { S.bulkUpsert = orig; }
    var after = S.get('products', p.id).unitPrice;
    return { pass: !!err && after === price && S.count('salesActuals') === nSales, value: { error: !!err, priceAfter: after, priceBefore: price, salesRows: S.count('salesActuals') - nSales } };
  } });

  // ---------- ۴۲: همبستگی خطا و نوسان بدون فصلی ----------
  H.add({ id: 'T42', issue: 42, title: 'ذخیره ماده کلیدی با همبستگی خطا بیشتر شود؛ نوسان فصلی خطا حساب نشود', run: async function () {
    var S = await H.enter('ZMC');
    var ssKeys = function () { var r = H.flow(); return sum((r.envelope.keys || []).map(function (k) { return k.ss || 0; })); };
    S.saveSettings({ errorCorrelation: 0 }); var s0 = ssKeys();
    S.saveSettings({ errorCorrelation: 1 }); var s1 = ssKeys();
    S.saveSettings({ errorCorrelation: 0 });
    // خطای نسبی بدون آزمون گذشته: ضریب تغییرات پس از حذف فصلی ≤ ضریب تغییرات خام
    S.setMeta('statRun', null); IBP.flow.invalidate();
    var si = IBP.analytics.salesIndex(), J = IBP.jalali, cyc = IBP.analytics.ctx().cycle, raw = [], ds = [];
    S.all('products').forEach(function (p) {
      var v = J.range(J.addMonths(cyc, -12), 12).map(function (per) { var m = si.get(per), x = m && m.get(p.id); return x ? x.qty : 0; });
      var mu = sum(v) / 12; if (!(mu > 0)) return;
      raw.push(Math.sqrt(v.reduce(function (a, x) { return a + (x - mu) * (x - mu); }, 0) / 12) / mu);
      ds.push(IBP.pc ? IBP.pc.relError(p, cyc) : raw[raw.length - 1]);
    });
    var mRaw = sum(raw) / raw.length, mDs = sum(ds) / ds.length;
    return { pass: s1 > s0 * 1.05 && mDs < mRaw, value: { keySS_rho0_t: H.r0(s0 / 1000), keySS_rho1_t: H.r0(s1 / 1000), rawCV: H.r0(mRaw, 3), deseasonalized: H.r0(mDs, 3) } };
  } });

  // ---------- ۴۳: هشدار کهنگی داده درون‌گروهی ----------
  H.add({ id: 'T43', issue: 43, title: 'نیاز/برنامه درون‌گروهی از چرخه قبل یا دریافت‌نشده هشدار بدهد', run: async function () {
    var S = await H.enter('ARZ');
    var cyc = IBP.analytics.ctx().cycle, prev = IBP.jalali.addMonths(cyc, -1);
    S.setMeta('icDemand', { at: new Date(Date.now() - 40 * 864e5).toISOString(), cycle: prev, byProduct: {}, byBuyer: {}, sources: [{ company: 'ZMC', companyName: 'زرماکارون', material: 'آرد', product: 'x', basis: 'برنامه تأییدشده', cycle: prev, stale: true }] });
    var r = H.flow(), w = r.warnings.filter(function (x) { return /چرخه قبل|روز پیش|دریافت نشده/.test(x.text); });
    return { pass: w.length >= 2, value: { staleWarnings: w.length, sample: (w[0] || {}).text } };
  } });

  // ---------- ۴۵: دستیار Claude پیش‌فرض خاموش و نیازمند تأیید ----------
  H.add({ id: 'T45', issue: 45, title: 'Claude پیش‌فرض خاموش؛ بدون مجوز شرکت و تأیید کاربر فراخوانی نشود', run: async function () {
    var S = await H.enter('ZMC');
    S.setMeta('agentConsent', null);
    var allowedDefault = IBP.agent.claudeAllowed ? IBP.agent.claudeAllowed() : true;
    var blocked = false;
    try { await IBP.agent.claude([], 'آزمون'); } catch (e) { blocked = /تأیید نشده/.test(e.message); }
    S.saveSettings({ aiAllowed: true }); S.setMeta('agentConsent', { at: new Date().toISOString() });
    var allowedAfter = IBP.agent.claudeAllowed ? IBP.agent.claudeAllowed() : true;
    S.saveSettings({ aiAllowed: false }); S.setMeta('agentConsent', null);
    return { pass: !allowedDefault && blocked && allowedAfter, value: { defaultAllowed: allowedDefault, callBlocked: blocked, afterApproval: allowedAfter } };
  } });
})();
