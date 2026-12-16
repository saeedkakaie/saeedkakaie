/*
 * برنامه‌ریزی تأمین: برنامه تولید با محدودیت ظرفیت (MPS)، پیش‌بینی موجودی، ذخیره اطمینان و نیاز مواد (MRP).
 *
 * یک منبع: برنامه جاری (current) همان برنامه چرخه IBP است (IBP.flow) تا صفحه‌های تأمین، مالی، داشبورد و هلدینگ
 * همه یک عدد ببینند. این فایل موتور برنامه تولید را برای چرخه و سناریوها فراهم می‌کند.
 *
 * برنامه تولید (روش ابتکاری، دو مرحله‌ای):
 *   مرحله ۱ — تقاضا: برای هر ماه و هر محصول (به ترتیب اولویت) نیاز خالص = تقاضا − موجودی؛ گرد به اندازه بچ.
 *     تخصیص: ظرفیت عادی خط اصلی ← خط جایگزین ← پیش‌ساخت در ماه‌های قبل (با رعایت ماندگاری) ← اضافه‌کاری ← کمبود.
 *   مرحله ۲ — ذخیره اطمینان: فقط با ظرفیت باقی‌مانده پس از تقاضای همه محصولات (بدون پیش‌ساخت).
 *   هر تخصیص: ساعت = مقدار ÷ نرخ + زمان راه‌اندازی (یک بار برای هر محصول، خط و ماه)؛ ظرفیت هر ماه از تقویم کاری.
 *   محدودیت مواد (اختیاری): تولید هر ماه از موجودی تجمعی مواد در دسترس بیشتر نمی‌شود؛ ماده گلوگاه ثبت می‌شود.
 *   محصول جانبی (سبوس، کنجاله …) برنامه جدا ندارد؛ تولید آن = ورودی فرایند × سهم (جدول بازدهی).
 *   بازنویسی دستی MPS (mpsOverrides) مقدار تولید همان ماه را تعیین می‌کند.
 *   در موتور پایتون همین مسئله با برنامه‌ریزی خطی حل می‌شود؛ نتیجه فقط با وضعیت «بهینه» و اثر انگشت ورودی‌ها استفاده می‌شود.
 */
(function (IBP) {
  'use strict';

  var J = IBP.jalali, S = IBP.store, A = IBP.analytics;

  function zOf(p) {
    // تابع معکوس نرمال (تقریب Acklam) برای سطح خدمت
    p = Math.min(0.9999, Math.max(0.5, p));
    var a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239];
    var b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
    var c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    var d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
    var q, r;
    if (p > 0.97575) {
      q = Math.sqrt(-2 * Math.log(1 - p));
      return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  function zeros(n) { return new Array(n).fill(0); }

  function options(o) {
    var st = S.settings();
    o = o || {};
    return {
      months: o.months || 12,
      serviceLevel: o.serviceLevel || st.serviceLevelTarget || 0.95,
      ssMethod: o.ssMethod || st.ssMethod || 'statistical',
      overtimePct: o.overtimePct !== undefined ? o.overtimePct : (st.overtimePct !== undefined ? st.overtimePct : 0.1),
      prebuildMonths: o.prebuildMonths !== undefined ? o.prebuildMonths : (st.prebuildMonths !== undefined ? st.prebuildMonths : 3),
      productionLeadDays: o.productionLeadDays || st.productionLeadDays || 7,
      version: o.version || st.supplyVersion || null,
      overrides: o.overrides || S.meta('mpsOverrides') || {},
      demandFactor: o.demandFactor || null,     // سناریو: ضریب تقاضا (عدد یا {familyId: ضریب})
      demandMap: o.demandMap || null,           // چرخه: تقاضای تأییدشده (Map محصول → آرایه ماهانه)
      ssFn: o.ssFn || null,                     // ذخیره اطمینان (محصول، تقاضا) → آرایه؛ پیش‌فرض: تابع مشترک چرخه
      capacityFactor: o.capacityFactor || 1,    // سناریو: ضریب ظرفیت همه خطوط
      order: o.order || null,                   // ترتیب اولویت محصولات (شناسه‌ها)
      gate: o.gate || null,                     // محدودیت مواد (IBP.flow.materialGate)
      twoPhase: o.twoPhase !== undefined ? o.twoPhase : st.ssTwoPhase !== false
    };
  }

  /** داده پایه برنامه: محصولات، تقاضا، موجودی، مسیرها، ظرفیت ماهانه */
  function inputs(opts) {
    var o = options(opts), ctx = A.ctx(), cycle = ctx.cycle;
    var periods = J.range(cycle, o.months);
    var ver = o.version || A.planVersion(cycle);
    var fmap = A.forecastMap(ver, cycle);
    if (!fmap.size) fmap = A.forecastMap('اجماعی', cycle);
    if (!fmap.size) fmap = A.forecastMap('آماری', cycle);
    var inv = A.inventoryByProduct();
    var z = zOf(o.serviceLevel);
    var md = IBP.pc.model(cycle);
    var rank = { A: 0, B: 1, C: 2 };
    var products = S.all('products').filter(function (p) { return p.active !== false && p.lifecycle !== 'توقف'; });
    if (o.order) {
      var pos = {};
      o.order.forEach(function (id, i) { pos[id] = i; });
      products.sort(function (a, b) { return (pos[a.id] !== undefined ? pos[a.id] : 1e9) - (pos[b.id] !== undefined ? pos[b.id] : 1e9); });
    } else {
      products.sort(function (a, b) { return (a.abc in rank ? rank[a.abc] : 2) - (b.abc in rank ? rank[b.abc] : 2) || (b.unitPrice || 0) - (a.unitPrice || 0); });
    }
    var resById = {};
    S.all('resources').forEach(function (r) { resById[r.id] = r; });
    var routes = {};
    S.all('routings').forEach(function (r) {
      var res = resById[r.resourceId], mp = md.mainOf[r.productId], p = S.get('products', r.productId);
      var uph = r.unitsPerHour;
      // آسیاب / پرس: نرخ هر محصول از ظرفیت ورودی (تن در ساعت) و سهم خروجی اصلی
      if (res && res.inputTonsPerHour > 0 && mp && p && p.unitWeightKg > 0) uph = res.inputTonsPerHour * 1000 / (p.unitWeightKg / mp.main);
      if (!(uph > 0)) return;
      (routes[r.productId] = routes[r.productId] || []).push(Object.assign({}, r, { unitsPerHour: uph }));
    });
    Object.keys(routes).forEach(function (k) { routes[k].sort(function (a, b) { return (a.priority || 1) - (b.priority || 1); }); });
    var ssFn = o.ssFn || (IBP.flow && IBP.flow.ssFunction ? IBP.flow.ssFunction() : null);

    var items = products.map(function (p) {
      var df = !o.demandFactor ? 1 : typeof o.demandFactor === 'number' ? o.demandFactor : (o.demandFactor[p.familyId] !== undefined ? o.demandFactor[p.familyId] : (o.demandFactor.all || 1));
      var dm = o.demandMap ? o.demandMap.get(p.id) : null;
      var dem = o.demandMap ? periods.map(function (per, t) { return dm && dm[t] ? dm[t] : 0; })
        : periods.map(function (per) { var m = fmap.get(p.id); return (m ? (m.get(per) || 0) : 0) * df; });
      var byp = !!md.byOf[p.id];
      var rel = IBP.pc.relError(p, cycle);
      var shelfM = p.shelfLifeDays ? p.shelfLifeDays / 30 : 99;
      var ss = byp ? zeros(periods.length) : ssFn ? ssFn(p, dem, rel) : dem.map(function () { return 0; });
      return {
        product: p, demand: dem, ss: ss, rel: rel, open: inv.get(p.id) || 0, shelfMonths: shelfM, byproduct: byp,
        batch: p.batchSize > 0 ? p.batchSize : 0, routes: byp ? [] : (routes[p.id] || []),
        maxCarry: Math.max(0, Math.min(o.prebuildMonths, Math.floor(shelfM * 0.6)))
      };
    });
    var resources = S.all('resources').map(function (r) {
      var capT = periods.map(function (per) { return A.resourceCapacity(r, per) * (o.capacityFactor || 1); });
      return { resource: r, cap: capT[0], capT: capT };
    });
    return { o: o, cycle: cycle, periods: periods, items: items, resources: resources, z: z, version: ver };
  }

  /** برنامه تولید ابتکاری دو مرحله‌ای با محدودیت ظرفیت، زمان راه‌اندازی و محدودیت مواد */
  function planLocal(inp) {
    var T = inp.periods.length, o = inp.o, gate = o.gate;
    var capLeft = {}, capOT = {};
    inp.resources.forEach(function (r) { capLeft[r.resource.id] = r.capT.slice(); capOT[r.resource.id] = r.capT.map(function (c) { return c * o.overtimePct; }); });
    var alloc = [], setupDone = {};
    var frozen = Math.max(0, S.settings().frozenMonths || 0);
    var planned = inp.items.filter(function (it) { return !it.byproduct; });
    var state = {};
    planned.forEach(function (it) { state[it.product.id] = { inv: it.open, ov: {} }; });

    function take(it, t, qty, kind, useOT) {
      var done = 0, pid = it.product.id;
      it.routes.forEach(function (rt, ri) {
        if (done >= qty - 1e-9) return;
        if (kind === 'primary' && ri > 0) return;
        if (kind === 'alt' && ri === 0) return;
        var pool = useOT ? capOT[rt.resourceId] : capLeft[rt.resourceId];
        if (!pool) return;
        var key = pid + '|' + rt.resourceId + '|' + t;
        var setup = setupDone[key] ? 0 : (rt.setupHours || 0);
        var hrs = pool[t] - setup;
        if (hrs <= 0.01) return;
        var q = Math.min(qty - done, hrs * rt.unitsPerHour);
        if (gate) q = Math.min(q, gate.max(pid, t, qty - done));
        if (q <= 1e-9) return;
        pool[t] -= setup + q / rt.unitsPerHour;
        setupDone[key] = true;
        if (gate) gate.use(pid, t, q);
        done += q;
        alloc.push({ pid: pid, rid: rt.resourceId, t: t, qty: q, setup: setup, kind: useOT ? 'overtime' : (ri === 0 ? 'primary' : 'alt') });
      });
      return done;
    }
    function buy(it, t, qty) {
      // کالای بدون مسیر تولید (بازرگانی): بدون ظرفیت، فقط محدودیت مواد
      var q = gate ? Math.min(qty, gate.max(it.product.id, t, qty)) : qty;
      if (q <= 1e-9) return 0;
      if (gate) gate.use(it.product.id, t, q);
      alloc.push({ pid: it.product.id, rid: null, t: t, qty: q, setup: 0, kind: 'purchase' });
      return q;
    }

    // ---------- مرحله ۱: تقاضا (و بازنویسی دستی) ----------
    for (var t = 0; t < T; t++) {
      planned.forEach(function (it) {
        var st = state[it.product.id], pid = it.product.id;
        var avail = st.inv;
        var ov = (o.overrides[pid] || {})[inp.periods[t]];
        var hasOv = ov !== undefined && ov !== null && ov !== '';
        var need = hasOv ? Math.max(0, Number(ov) || 0) : Math.max(0, it.demand[t] + (o.twoPhase ? 0 : it.ss[t]) - avail);
        if (hasOv) st.ov[t] = true;
        if (!hasOv && need > 0 && it.batch) need = Math.ceil(need / it.batch - 1e-9) * it.batch;
        var got = 0;
        if (need > 0) {
          if (!it.routes.length) got = buy(it, t, need);
          else {
            got = take(it, t, need, 'primary', false);
            if (got < need) got += take(it, t, need - got, 'alt', false);
            // پیش‌ساخت در ماه‌های قبل (بعد از افق منجمد، در محدوده ماندگاری)
            for (var k = 1; !hasOv && got < need - 1e-9 && k <= it.maxCarry && t - k >= Math.min(frozen, t); k++) {
              var before = alloc.length;
              got += take(it, t - k, need - got, 'any', false);
              for (var ai = before; ai < alloc.length; ai++) { alloc[ai].kind = 'prebuild'; alloc[ai].prebuildFor = t; }
            }
            if (got < need - 1e-9) got += take(it, t, need - got, 'any', true);
          }
        }
        st.inv = Math.max(0, avail + got - it.demand[t]);
      });
    }

    // ---------- مرحله ۲: ذخیره اطمینان با ظرفیت باقی‌مانده ----------
    if (o.twoPhase) {
      var prodBy = {};
      alloc.forEach(function (a) { (prodBy[a.pid] = prodBy[a.pid] || zeros(T))[a.t] += a.qty; });
      var invEnd = {};
      planned.forEach(function (it) {
        var pr = prodBy[it.product.id] || zeros(T), v = it.open, arr = [];
        for (var t2 = 0; t2 < T; t2++) { v = Math.max(0, v + pr[t2] - it.demand[t2]); arr.push(v); }
        invEnd[it.product.id] = arr;
      });
      for (var t3 = 0; t3 < T; t3++) {
        planned.forEach(function (it) {
          var pid = it.product.id, st = state[pid];
          if (st.ov[t3]) return;
          var gap = (it.ss[t3] || 0) - invEnd[pid][t3];
          if (gap <= 0.5) return;
          var got = 0;
          if (!it.routes.length) got = buy(it, t3, gap);
          else {
            got = take(it, t3, gap, 'primary', false);
            if (got < gap) got += take(it, t3, gap - got, 'alt', false);
            if (got < gap - 1e-9) got += take(it, t3, gap - got, 'any', true);
          }
          if (got > 0) for (var u = t3; u < T; u++) invEnd[pid][u] += got;
        });
      }
    }
    // ---------- محصولات جانبی از جدول بازدهی ----------
    var byps = inp.items.filter(function (it) { return it.byproduct; });
    if (byps.length) {
      var prodMap = {};
      alloc.forEach(function (a) { (prodMap[a.pid] = prodMap[a.pid] || zeros(T))[a.t] += a.qty; });
      var cp = IBP.pc.coproducts(inp.periods, prodMap);
      byps.forEach(function (it) {
        var sup = cp.supplyByProduct[it.product.id] || zeros(T);
        sup.forEach(function (q, t4) { if (q > 0) alloc.push({ pid: it.product.id, rid: null, t: t4, qty: q, setup: 0, kind: 'coproduct' }); });
      });
    }
    var plan = project(inp, alloc);
    if (gate) plan.materialGate = gate.report();
    return plan;
  }

  /** پیش‌بینی موجودی، کمبود، بار ظرفیت و شاخص‌ها از تخصیص تولید */
  function project(inp, alloc, engine) {
    var T = inp.periods.length, byP = {}, byR = {};
    inp.items.forEach(function (it) { byP[it.product.id] = { prod: zeros(T), prebuild: zeros(T), overtime: zeros(T), alt: zeros(T) }; });
    inp.resources.forEach(function (r) {
      byR[r.resource.id] = { resource: r.resource, cap: r.cap, capT: r.capT, hours: zeros(T), setup: zeros(T), overtime: zeros(T), byProduct: {} };
    });
    var routeOf = {};
    inp.items.forEach(function (it) { it.routes.forEach(function (r) { routeOf[it.product.id + '|' + r.resourceId] = r; }); });
    alloc.forEach(function (a) {
      var bp = byP[a.pid]; if (!bp) return;
      bp.prod[a.t] += a.qty;
      if (a.kind === 'prebuild') bp.prebuild[a.t] += a.qty;
      if (a.kind === 'overtime') bp.overtime[a.t] += a.qty;
      if (a.kind === 'alt') bp.alt[a.t] += a.qty;
      var rr = byR[a.rid], rt = routeOf[a.pid + '|' + a.rid];
      if (rr && rt) {
        var hrs = a.qty / rt.unitsPerHour + (a.setup || 0);
        rr.hours[a.t] += hrs;
        rr.setup[a.t] += a.setup || 0;
        if (a.kind === 'overtime') rr.overtime[a.t] += hrs;
        var bpr = rr.byProduct[a.pid] = rr.byProduct[a.pid] || zeros(T);
        bpr[a.t] += hrs;
      }
    });
    var rows = inp.items.map(function (it) {
      var bp = byP[it.product.id], inv = it.open, invArr = [], short = [], cover = [];
      for (var t = 0; t < T; t++) {
        var end = inv + bp.prod[t] - it.demand[t];
        short.push(end < 0 ? -end : 0);
        inv = Math.max(0, end);
        invArr.push(inv);
        var nd = it.demand[t + 1] !== undefined ? it.demand[t + 1] : it.demand[t];
        cover.push(nd > 0 ? inv / nd : null);
      }
      var p = it.product, dem = A.sum(it.demand), sh = A.sum(short);
      return {
        product: p, demand: it.demand, ss: it.ss, production: bp.prod, prebuild: bp.prebuild, overtime: bp.overtime, alt: bp.alt,
        inventory: invArr, shortage: short, cover: cover, open: it.open, rel: it.rel, byproduct: !!it.byproduct,
        fillRate: dem > 0 ? 1 - sh / dem : 1,
        belowSS: invArr.filter(function (v, i) { return v < it.ss[i] * 0.999 - 0.5; }).length,
        excess: invArr.filter(function (v, i) { return it.demand[i + 1] !== undefined && v > (it.demand[i + 1] || 0) * (S.settings().excessMonths || 3); }).length
      };
    });
    var res = inp.resources.map(function (r) {
      var x = byR[r.resource.id];
      x.util = x.hours.map(function (hh, t) { return x.capT[t] ? hh / x.capT[t] : null; });
      x.peak = Math.max.apply(null, x.util.concat([0]));
      x.avg = A.sum(x.util, function (u) { return u || 0; }) / T;
      return x;
    });
    var totDem = 0, totShort = 0, totDemV = 0, totShortV = 0;
    rows.forEach(function (r) {
      totDem += A.sum(r.demand); totShort += A.sum(r.shortage);
      totDemV += A.sum(r.demand) * (r.product.unitPrice || 0); totShortV += A.sum(r.shortage) * (r.product.unitPrice || 0);
    });
    var invValue = inp.periods.map(function (_, t) { return A.sum(rows, function (r) { return r.inventory[t] * (r.product.unitCost || 0); }); });
    var invTons = inp.periods.map(function (_, t) { return A.sum(rows, function (r) { return r.inventory[t] * (r.product.unitWeightKg || 0) / 1000; }); });
    var prodTons = inp.periods.map(function (_, t) { return A.sum(rows, function (r) { return r.production[t] * (r.product.unitWeightKg || 0) / 1000; }); });
    var demTons = inp.periods.map(function (_, t) { return A.sum(rows, function (r) { return r.demand[t] * (r.product.unitWeightKg || 0) / 1000; }); });
    return {
      engine: engine || 'local', cycle: inp.cycle, periods: inp.periods, options: inp.o, z: inp.z,
      rows: rows, resources: res,
      kpi: {
        fillRate: totDem ? 1 - totShort / totDem : 1, fillRateValue: totDemV ? 1 - totShortV / totDemV : 1,
        shortageValue: totShortV, prebuild: A.sum(rows, function (r) { return A.sum(r.prebuild); }),
        prebuildTons: A.sum(rows, function (r) { return A.sum(r.prebuild) * (r.product.unitWeightKg || 0) / 1000; }),
        overtimeHours: A.sum(res, function (r) { return A.sum(r.overtime); }),
        setupHours: A.sum(res, function (r) { return A.sum(r.setup); }),
        bottlenecks: A.sum(res, function (r) { return r.util.filter(function (u) { return u > 1.0001; }).length; }),
        avgUtil: res.length ? A.sum(res, function (r) { return r.avg; }) / res.length : 0,
        belowSS: rows.filter(function (r) { return r.belowSS > 0; }).length
      },
      invValue: invValue, invTons: invTons, prodTons: prodTons, demTons: demTons
    };
  }

  /* ---------------- MRP (همان MRP چرخه) ---------------- */
  function mrp(plan) { return IBP.flow.mrpFor(plan); }

  /* ---------------- برنامه جاری = برنامه چرخه IBP (یک منبع) ---------------- */
  function current() {
    var r = IBP.flow.compute();
    return { plan: r.capacity.plan, mrp: r.mrp, inputs: r.capacity.inputs, flow: r };
  }
  function compute() { return current(); }

  /** بسته ارسالی به موتور پایتون برای بهینه‌سازی خطی */
  function enginePayload(inp) {
    var planned = inp.items.filter(function (it) { return !it.byproduct; });
    return {
      periods: inp.periods, overtimePct: inp.o.overtimePct, frozen: S.settings().frozenMonths || 0,
      products: planned.map(function (it) {
        return {
          id: it.product.id, demand: it.demand, ss: it.ss, open: it.open, maxCarry: it.maxCarry,
          unitCost: it.product.unitCost || 0, unitPrice: it.product.unitPrice || 0, priority: it.product.abc || 'C',
          routes: it.routes.map(function (r, i) { return { resourceId: r.resourceId, unitsPerHour: r.unitsPerHour, setupHours: r.setupHours || 0, alt: i > 0 }; })
        };
      }),
      resources: inp.resources.map(function (r) { return { id: r.resource.id, capacity: r.cap, capacityByMonth: r.capT, costPerHour: r.resource.costPerHour || 0 }; })
    };
  }
  /** اثر انگشت ورودی‌های بهینه‌سازی (اگر داده تغییر کند، نتیجه ذخیره‌شده کنار گذاشته می‌شود) */
  function fingerprintOf(inp) { return IBP.pc.fingerprint(enginePayload(inp)); }

  /** نتیجه ذخیره‌شده پایتون اگر با ورودی‌های فعلی همخوان باشد */
  function savedRun(inp) {
    var run = S.meta('supplyRun');
    if (!run || run.engine !== 'python' || run.cycle !== inp.cycle || !run.alloc || run.status !== 'optimal') return null;
    if (!run.fingerprint || run.fingerprint !== fingerprintOf(inp)) return null;
    return run;
  }

  /** بهینه‌سازی با موتور پایتون (LP)؛ فقط نتیجه «بهینه» ذخیره می‌شود، در غیر این صورت خطا و برنامه داخلی */
  function optimize() {
    var r = IBP.flow.compute(), inp = r.capacity.inputs;
    var local = function (err) { return { plan: r.capacity.plan, engine: 'local', error: err || null }; };
    if (!IBP.engine.online()) return Promise.resolve(local('موتور تحلیل در دسترس نیست'));
    var payload = enginePayload(inp), fp = IBP.pc.fingerprint(payload);
    return IBP.engine.call('/supply/optimize', payload, { timeout: 120000 }).then(function (res) {
      if (!res || res.status !== 'optimal' || !Array.isArray(res.allocations)) {
        var msg = 'موتور بهینه‌سازی به جواب بهینه نرسید (' + ((res && (res.message || res.status)) || 'بدون پاسخ') + ')؛ برنامه داخلی استفاده شد';
        return local(msg);
      }
      S.setMeta('supplyRun', { cycle: inp.cycle, at: new Date().toISOString(), engine: 'python', status: res.status, objective: res.objective, alloc: res.allocations, fingerprint: fp });
      IBP.flow.invalidate();
      return { plan: IBP.flow.compute().capacity.plan, engine: 'python' };
    }, function (e) { return local('خطا در ارتباط با موتور: ' + (e && e.message || e)); });
  }
  function clearOptimized() { S.setMeta('supplyRun', null); if (IBP.flow) IBP.flow.invalidate(); }

  /** محاسبه مستقل (بدون کش) برای سناریوها */
  function scenario(opts) {
    var plan = planLocal(inputs(Object.assign({ overrides: {} }, opts || {})));
    return { plan: plan, mrp: mrp(plan) };
  }

  IBP.supply = { scenario: scenario, zOf: zOf, options: options, inputs: inputs, planLocal: planLocal, project: project, mrp: mrp, compute: compute, current: current, optimize: optimize, enginePayload: enginePayload, fingerprintOf: fingerprintOf, savedRun: savedRun, clearOptimized: clearOptimized };
})(window.IBP = window.IBP || {});
