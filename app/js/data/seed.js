/*
 * مولد داده تستی برای شرکت‌های هلدینگ غذایی.
 * از روی الگوی یک شرکت هلدینگ زر داده کامل همان شرکت را می‌سازد:
 * داده پایه + ۳۶ ماه فروش واقعی (با اثر واقعی رمضان و محرم) + پیش‌بینی ۱۸ ماه آینده
 * + سوابق پیش‌بینی آماری و اجماعی برای سنجش دقت + بودجه + موجودی + مناسبت‌ها و اثرها
 * + جریان‌های درون‌گروهی (مشتری و تأمین‌کننده شرکت‌های دیگر هلدینگ).
 * مولد تصادفی با seed ثابت است تا هر بار همان داده تولید شود.
 */
(function (IBP) {
  'use strict';

  var J = IBP.jalali;
  var COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'];
  var MANAGERS = ['مهندس رضایی', 'خانم احمدی', 'مهندس کریمی', 'خانم محمدی', 'مهندس حسینی', 'خانم نوری', 'مهندس اکبری', 'خانم موسوی'];
  var EXPORT_REGION = { code: 'R9', name: 'بازارهای صادراتی', manager: 'مهندس صادقی' };
  var NAMES = ['آریا', 'سپهر', 'البرز', 'کوثر', 'مهرگان', 'پارسیان', 'آفتاب', 'نگین', 'ستاره شرق', 'زاگرس', 'دماوند', 'خلیج فارس',
    'کاسپین', 'آرمان', 'بهار', 'نوین', 'پیشگام', 'اطلس', 'سپید', 'رهآورد', 'افق', 'کیمیا', 'آوند', 'تابان', 'مروارید',
    'ارغوان', 'سهند', 'سبلان', 'هامون', 'آرین', 'پرشین', 'یاس', 'شایان', 'بامداد', 'فراز', 'ماهان'];
  // تأمین‌کنندگان نمونه به تفکیک نوع: مواد اولیه داخلی، بسته‌بندی، واردات
  var SUPPLIERS = [
    { prefix: 'شرکت غله و فراورده‌های کشاورزی', cat: 'raw' }, { prefix: 'بازرگانی نهاده', cat: 'raw' }, { prefix: 'تأمین‌گستر مواد غذایی', cat: 'raw' },
    { prefix: 'صنایع بسته‌بندی', cat: 'pack' }, { prefix: 'چاپ و لفاف', cat: 'pack' },
    { prefix: 'بازرگانی خارجی', cat: 'import' }, { prefix: 'واردات کالای اساسی', cat: 'import' }
  ];
  var SUPPLIER_CITIES = ['تهران', 'اصفهان', 'تبریز', 'شیراز', 'مشهد', 'قزوین', 'دبی', 'استانبول'];

  function rng(seed) {
    var a = seed >>> 0;
    var f = function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.range = function (lo, hi) { return lo + (hi - lo) * f(); };
    f.int = function (lo, hi) { return Math.floor(f.range(lo, hi + 1)); };
    f.pick = function (arr) { return arr[Math.floor(f() * arr.length)]; };
    f.normal = function () {
      var u = 1 - f(), v = f();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    f.shuffle = function (arr) {
      var a2 = arr.slice();
      for (var i = a2.length - 1; i > 0; i--) { var j = Math.floor(f() * (i + 1)); var t = a2[i]; a2[i] = a2[j]; a2[j] = t; }
      return a2;
    };
    return f;
  }
  function hash(s) { var x = 2166136261; for (var i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; }

  function roundTo(v, step) { return Math.round(v / step) * step; }
  function pad3(n) { return String(n).padStart(3, '0'); }
  function iso(p, day) {
    var jy = J.year(p), jm = J.month(p);
    var g = J.toGregorian(jy, jm, Math.min(day, J.monthLength(jy, jm)));
    return g.gy + '-' + String(g.gm).padStart(2, '0') + '-' + String(g.gd).padStart(2, '0');
  }
  function lastDayIso(p) { return iso(p, 31); }

  /**
   * تولید داده کامل یک شرکت. خروجی: { data: { entity: [records] }, settings }
   * opts: { templateId, cyclePeriod, historyMonths, horizonMonths, seed, fiscalStartMonth, companyName, companyCode, thresholds }
   */
  function generate(opts) {
    opts = opts || {};
    var tpl = IBP.templates.get(opts.templateId || 'zarmacaron');
    var b2c = tpl.model !== 'B2B';
    var R = rng(opts.seed || hash(tpl.id + '1405'));
    var cycle = opts.cyclePeriod || J.currentPeriod();
    var H = opts.historyMonths || 36, F = opts.horizonMonths || 18;
    var histPeriods = J.range(J.addMonths(cycle, -H), H);
    var futPeriods = J.range(cycle, F);
    var inflation = 0.025; // تورم ماهانه قیمت فروش
    var id = 0;
    function nid(prefix) { id++; return prefix + id.toString(36); }
    var companyCode = opts.companyCode || tpl.code;

    var out = {
      plants: [], warehouses: [], resources: [], families: [], products: [], routings: [],
      suppliers: [], materials: [], bom: [], channels: [], regions: [], customers: [],
      salesActuals: [], forecasts: [], budgets: [], inventory: [], materialInventory: [], cycleSteps: [],
      promotions: [], demandInputs: [], materialPurchases: [], cashItems: [], loans: [], processYields: [], calendar: [],
      events: [], eventImpacts: [], demandAdjustments: [], actions: []
    };

    /* ---------- کارخانه (کد پلنت = کد شرکت) و انبار ---------- */
    var plantWh = {};
    tpl.plants.forEach(function (p, pi) {
      var rec = { id: nid('pl'), code: pi === 0 ? companyCode : p.code, name: p.name, city: p.city || '', workingDays: 25, active: true };
      out.plants.push(rec);
      var site = p.site || p.city || rec.code;
      var fg = { id: nid('wh'), code: 'FG-' + rec.code, name: 'انبار محصول ' + site, plantId: rec.id, type: 'محصول نهایی', capacity: R.int(3, 8) * 1000 };
      var rm = { id: nid('wh'), code: 'RM-' + rec.code, name: 'انبار مواد ' + site, plantId: rec.id, type: 'مواد اولیه', capacity: R.int(2, 5) * 1000 };
      out.warehouses.push(fg, rm);
      plantWh[rec.id] = { fg: fg, rm: rm };
    });
    var dc = b2c ? { id: nid('wh'), code: 'DC-01', name: 'مرکز توزیع تهران', plantId: out.plants[0].id, type: 'توزیع', capacity: 6000 } : null;
    if (dc) out.warehouses.push(dc);

    /* ---------- بازار ---------- */
    var hasExport = tpl.channels.some(function (c) { return c.export; });
    (tpl.regions || []).concat(hasExport ? [EXPORT_REGION] : []).forEach(function (r, ri) {
      out.regions.push({ id: nid('rg'), code: r.code, name: r.name, manager: r.manager || MANAGERS[ri % MANAGERS.length] });
    });
    var domesticRegions = out.regions.filter(function (r) { return r.code !== 'R9'; });
    var exportRegion = out.regions.filter(function (r) { return r.code === 'R9'; })[0];
    // خریداران درون‌گروهی: شرکت‌هایی که کالای درون‌گروهی این شرکت در BOM آن‌ها آمده است
    var buyers = [];
    tpl.families.forEach(function (f) {
      if (!f.intercompany) return;
      f.items.forEach(function (item, ii) {
        IBP.templates.buyersOf(tpl.code, f.code + '-' + (101 + ii)).forEach(function (b) { if (buyers.indexOf(b) < 0) buyers.push(b); });
      });
    });

    var names = R.shuffle(NAMES), ni = 0;
    tpl.channels.forEach(function (c) {
      var ch = { id: nid('ch'), code: c.code, name: c.name, discount: c.discount, internal: !!c.internal };
      out.channels.push(ch);
      if (c.internal) {
        // مشتریان درون‌گروهی: شرکت‌های خریدار هلدینگ
        buyers.forEach(function (b) {
          out.customers.push({
            id: nid('cu'), code: 'IC-' + b, name: IBP.templates.companyName(b) + ' (درون‌گروهی)', channelId: ch.id, regionId: domesticRegions[0].id,
            tier: 'کلیدی', creditLimit: 0, paymentDays: 30, _w: 1, _disc: 0, _internal: true, _buyer: b
          });
        });
        return;
      }
      if (c.perBranch) {
        // B2C: هر شعبه پخش یک مشتری (فروش شعبه به خرده‌فروشان منطقه)
        domesticRegions.forEach(function (rg) {
          out.customers.push({
            id: nid('cu'), code: 'C' + pad3(out.customers.length + 1), name: c.prefix + ' ' + rg.name, channelId: ch.id, regionId: rg.id, tier: 'کلیدی',
            creditLimit: 0, paymentDays: 0, _w: 2.2 * R.range(0.6, 1.6), _disc: c.discount
          });
        });
        return;
      }
      var n = c.count || 3;
      for (var i = 0; i < n; i++) {
        var nm = names[ni % names.length] + (ni >= names.length ? ' ' + (Math.floor(ni / names.length) + 1) : '');
        ni++;
        var region = c.export ? exportRegion : (i < domesticRegions.length ? domesticRegions[i] : R.pick(domesticRegions));
        var tier = R() < 0.2 ? 'کلیدی' : (R() < 0.45 ? 'مهم' : 'عادی');
        // B2B: تمرکز بالای مشتریان (چند مشتری بزرگ با قرارداد)
        var w = b2c ? (tier === 'کلیدی' ? 1.6 : tier === 'مهم' ? 1.1 : 0.7) * R.range(0.5, 1.5) : Math.pow(R.range(0.2, 1), 2.5) * 6;
        out.customers.push({
          id: nid('cu'), code: 'C' + pad3(out.customers.length + 1), name: c.prefix + ' ' + nm + (c.export ? ' (' + R.pick(['عراق', 'افغانستان', 'ارمنستان', 'تاجیکستان', 'عمان']) + ')' : ''),
          channelId: ch.id, regionId: region.id, tier: tier,
          creditLimit: roundTo(R.range(5, 80) * 1e9 * (b2c ? 1 : 4), 1e9), paymentDays: b2c ? R.pick([0, 15, 30, 45, 60]) : R.pick([30, 45, 60, 90, 120]),
          _w: w, _disc: c.discount
        });
      }
    });
    var internalCustomers = out.customers.filter(function (c) { return c._internal; });
    var externalCustomers = out.customers.filter(function (c) { return !c._internal; });

    /* ---------- تأمین‌کنندگان و مواد ---------- */
    // تأمین‌کنندگان بیرونی
    for (var s = 0; s < SUPPLIERS.length; s++) {
      var imp = SUPPLIERS[s].cat === 'import';
      out.suppliers.push({
        id: nid('sp'), code: 'S' + pad3(s + 1), _cat: SUPPLIERS[s].cat,
        name: SUPPLIERS[s].prefix + ' ' + names[(s + 7) % names.length],
        city: imp ? R.pick(['دبی', 'استانبول']) : R.pick(SUPPLIER_CITIES.slice(0, 6)),
        leadTimeDays: imp ? R.int(45, 90) : R.int(7, 30), reliability: Math.round(R.range(imp ? 0.7 : 0.82, 0.98) * 100) / 100, isImport: imp,
        advancePct: imp ? R.pick([0.3, 0.4, 0.5]) : SUPPLIERS[s].cat === 'pack' ? 0 : R.pick([0, 0.1, 0.2, 0.3]),
        paymentDays: imp ? R.pick([0, 15, 30]) : SUPPLIERS[s].cat === 'pack' ? R.pick([45, 60]) : R.pick([30, 45, 60])
      });
    }
    var internalSupplier = {};
    function supplierFor(m) {
      if (!m.internal) return R.pick(out.suppliers.filter(function (x) { return x._cat === (m.type === 'بسته‌بندی' ? 'pack' : 'raw'); }));
      var c = m.internal.company;
      if (!internalSupplier[c]) {
        internalSupplier[c] = { id: nid('sp'), code: 'IC-' + c, name: IBP.templates.companyName(c) + ' (درون‌گروهی)', city: 'هلدینگ', leadTimeDays: 7, reliability: 0.96, isImport: false, advancePct: 0, paymentDays: 30 };
        out.suppliers.push(internalSupplier[c]);
      }
      return internalSupplier[c];
    }
    var matByName = {};
    var anchors = (tpl.plan && tpl.plan.anchors) || [];
    function isAnchor(m) { return !!m.key || anchors.some(function (a) { return m.name.indexOf(a) === 0; }); }
    function material(m) {
      if (matByName[m.name]) return matByName[m.name];
      if (m.madeFrom) {
        // ماده نیمه‌ساخته: در همین شرکت از ماده مبنا تولید می‌شود (خرید ندارد)
        var baseM = material(m.madeFrom.spec);
        var mid = {
          id: nid('mt'), code: 'SF-' + pad3(out.materials.length + 1), name: m.name, type: 'نیمه‌ساخته', uom: m.uom, unitCost: m.cost, supplierId: null,
          internalCompany: '', internalProductCode: '', leadTimeDays: 2, leadTimeStdDays: 0, moq: 0, safetyStockDays: 5,
          isKey: false, madeFromId: baseM.id, madeFromRatio: m.madeFrom.ratio
        };
        out.materials.push(mid);
        matByName[m.name] = mid;
        return mid;
      }
      var sup = supplierFor(m);
      var imported = /وارداتی|پالم|سویا|کاکائو|دوروم|ذرت دانه|آنزیم/.test(m.name);
      if (imported && !m.internal) sup = R.pick(out.suppliers.filter(function (x) { return x._cat === 'import'; })) || sup;
      var rec = {
        id: nid('mt'), code: (m.type === 'بسته‌بندی' ? 'PK-' : 'RM-') + pad3(out.materials.length + 1),
        name: m.name, type: m.type, uom: m.uom, unitCost: m.cost, supplierId: sup.id,
        internalCompany: m.internal ? m.internal.company : '', internalProductCode: m.internal ? m.internal.product : '',
        leadTimeDays: sup.leadTimeDays, leadTimeStdDays: Math.round(sup.leadTimeDays * (sup.isImport ? R.range(0.2, 0.35) : R.range(0.1, 0.25))),
        moq: roundTo(R.range(1, 20) * (m.cost > 1e7 ? 10 : 1000), 10), safetyStockDays: R.pick([10, 15, 20, 30]),
        isKey: isAnchor(m)
      };
      out.materials.push(rec);
      matByName[m.name] = rec;
      return rec;
    }
    var shared = tpl.sharedMaterials.map(material);
    // ماده ورودی فرایندها (گندم، ذرت، جوانه، دانه روغنی)
    var procs = (tpl.processes || []).map(function (pc) { return { spec: pc, input: material(pc.input) }; });
    var procInputIds = procs.map(function (x) { return x.input.id; });

    /* ---------- خانواده، محصول، خط تولید ---------- */
    var products = [];
    var plant = out.plants[0];
    var linesByName = {};
    tpl.families.forEach(function (f, fi) {
      var fam = { id: nid('fm'), code: f.code, name: f.name, color: COLORS[fi % COLORS.length], description: 'خانواده ' + f.name };
      fam._f = f;
      out.families.push(fam);
      var lines = f.lines.map(function (ln) {
        if (linesByName[ln]) return linesByName[ln];
        var res = {
          id: nid('rs'), code: companyCode + '-L' + (Object.keys(linesByName).length + 1), name: ln, plantId: plant.id,
          type: /بسته‌بندی/.test(ln) ? 'بسته‌بندی' : 'خط تولید', shifts: R.pick([2, 3, 3]), hoursPerShift: 8,
          efficiency: Math.round(R.range(0.72, 0.9) * 100) / 100, costPerHour: roundTo(R.range(8, 40) * 1e6, 1e5),
          _target: R.pick([0.62, 0.7, 0.76, 0.82, 0.88, 0.95])
        };
        linesByName[ln] = res;
        out.resources.push(res);
        return res;
      });
      var famMats = f.materials.map(material);
      var season = f.season.slice();
      var avg = season.reduce(function (a, b) { return a + b; }, 0) / 12;
      season = season.map(function (x) { return x / avg; });

      f.items.forEach(function (item, ii) {
        var price = roundTo(R.range(f.price[0], f.price[1]), f.price[1] > 1e8 ? 1e6 : 1e4);
        var lifeR = R();
        var lifecycle = f.intercompany ? 'بلوغ' : lifeR < 0.06 ? 'معرفی' : lifeR < 0.14 ? 'افول' : lifeR < 0.38 ? 'رشد' : 'بلوغ';
        var growth = lifecycle === 'رشد' ? R.range(0.1, 0.28) : lifecycle === 'افول' ? R.range(-0.28, -0.1) : lifecycle === 'معرفی' ? 0.35 : R.range(-0.05, 0.1);
        var volR = R();
        var p = {
          id: nid('pr'), code: f.code + '-' + (101 + ii), name: item, familyId: fam.id, plantId: plant.id, uom: f.uom,
          unitWeightKg: Math.round(R.range(f.kg[0], f.kg[1]) * 10) / 10,
          unitPrice: price, unitCost: roundTo(price * R.range(f.cost[0], f.cost[1]), 1000), lifecycle: lifecycle,
          safetyStockDays: R.pick([7, 10, 15, 20]), intercompany: !!f.intercompany,
          batchSize: roundTo(R.range(0.05, 0.25) * f.volume[1], 10), shelfLifeDays: f.shelfLife || null,
          active: true,
          _base: f.itemVolume && f.itemVolume[ii] ? f.itemVolume[ii] : f.volume[0] + (f.volume[1] - f.volume[0]) * volR * volR,
          _growth: growth, _noise: R.pick([0.05, 0.06, 0.08, 0.1, 0.12, 0.2]), _season: season, _ev: f.events || {},
          _bias: R.range(-0.04, 0.12), _launch: lifecycle === 'معرفی' ? H - R.int(6, 10) : -999,
          _uph: R.range(f.uph[0], f.uph[1]),
          _sporadic: !f.intercompany && lifecycle !== 'معرفی' && R() < (b2c ? 0.08 : 0.12)
        };
        if (!b2c) p._noise = R.pick([0.06, 0.08, 0.1, 0.14, 0.18]);
        if (f.intercompany) p._buyers = IBP.templates.buyersOf(tpl.code, p.code);
        // محصول جانبی (سبوس، کنجاله، گلوتن، جوانه …): از ورودی فرایند به دست می‌آید؛ مسیر تولید ندارد
        p._byproduct = !!f.byproduct || (f.byproductItems || []).indexOf(item) >= 0;
        if (b2c && ii === 1 && fi < 2 && lifecycle !== 'معرفی' && !f.intercompany) {
          p._cannibalOf = products[products.length - 1].id; p._sporadic = false;
          products[products.length - 1]._noise = 0.16; products[products.length - 1]._sporadic = false;
        }
        p.launchDate = lifecycle === 'معرفی' ? iso(histPeriods[p._launch], 1) : iso(J.addMonths(cycle, -R.int(30, 120)), R.int(1, 28));
        out.products.push(p);
        products.push(p);

        var primary = lines.length > 1 && ii % 2 === 1 ? lines[1] : lines[0];
        if (!p._byproduct) out.routings.push({ id: nid('rt'), productId: p.id, resourceId: primary.id, unitsPerHour: 0, setupHours: R.pick([0.5, 1, 1.5, 2]), priority: 1, _p: p });
        if (lines.length > 1 && !p._byproduct) {
          var alt = primary === lines[0] ? lines[1] : lines[0];
          out.routings.push({ id: nid('rt'), productId: p.id, resourceId: alt.id, unitsPerHour: 0, setupHours: 2, priority: 2, _p: p, _alt: true });
        }

        // BOM: مواد خانواده (بر حسب کیلوگرم وزن محصول) + بسته‌بندی
        var withRatio = f.materials.some(function (m) { return m.ratio || m.perKg; });
        var picks = withRatio || famMats.length <= 2 ? famMats.slice() : R.shuffle(famMats).slice(0, R.int(2, Math.min(3, famMats.length)));
        var nInternal = picks.filter(function (m) { return m.internalCompany; }).length;
        if (p._byproduct) picks = picks.filter(function (m) { return procInputIds.indexOf(m.id) < 0 && !(m.name === 'ذرت دانه‌ای'); });
        var bomLines = picks.concat(f.bulk ? [] : shared.slice(0, 1)).map(function (m) {
          var spec = f.materials.filter(function (x) { return x.name === m.name; })[0] || {};
          if (spec.ratio) return { m: m, q: p.unitWeightKg * spec.ratio * R.range(0.97, 1.03), fixed: true };
          if (spec.perKg) return { m: m, q: Math.max(1, Math.round(p.unitWeightKg / spec.perKg)), fixed: true };
          // ماده درون‌گروهی: مجموع نسبت وزنی مواد درون‌گروهی حدود ۰٫۹ تا ۱ کیلوگرم به ازای هر کیلوگرم محصول
          if (m.internalCompany) return { m: m, q: p.unitWeightKg * R.range(0.9, 1.0) / nInternal, fixed: true };
          var q = m.uom === 'عدد' ? 1 : m.uom === 'کیلوگرم' && m.type === 'مواد اولیه' ? p.unitWeightKg * R.range(0.2, 0.5) : R.range(0.05, 0.4);
          return { m: m, q: q };
        });
        var raw = bomLines.reduce(function (a, l) { return a + l.q * l.m.unitCost; }, 0);
        var k = raw > 0 ? (p.unitCost * R.range(0.55, 0.7)) / raw : 1;
        var matCost = 0;
        bomLines.forEach(function (l) {
          var q = l.m.uom === 'عدد' && !l.fixed ? 1 : Math.round(l.q * (l.fixed ? 1 : Math.min(1.6, Math.max(0.6, k))) * 10000) / 10000;
          var sc = R.pick([0.01, 0.02, 0.03]);
          matCost += q * (1 + sc) * l.m.unitCost;
          out.bom.push({ id: nid('bm'), productId: p.id, materialId: l.m.id, qtyPer: q, scrap: sc });
        });
        // بهای تمام‌شده از BOM (سهم مواد از بهای تمام‌شده: صنایع غذایی B2C حدود ۶۰ تا ۷۲٪، کالاهای B2B حدود ۷۸ تا ۸۸٪)
        // و قیمت فروش با حاشیه متناسب مدل کسب‌وکار؛ قیمت درون‌گروهی با حاشیه انتقال کم
        if (withRatio && matCost > p.unitCost * 0.2) {
          p.unitCost = roundTo(matCost / (b2c ? R.range(0.6, 0.72) : R.range(0.78, 0.88)), 1000);
          var markup = f.intercompany ? R.range(1.05, 1.1) : b2c ? R.range(1.28, 1.5) : R.range(1.1, 1.24);
          p.unitPrice = roundTo(p.unitCost * markup, p.unitCost > 1e8 ? 1e6 : 1e4);
        }
      });
    });

    /* ---------- جدول بازدهی فرایند (هم‌محصولی) ---------- */
    var famByCode = {};
    out.families.forEach(function (fm) { famByCode[fm.code] = fm; });
    var prodByName = {};
    products.forEach(function (p) { if (!prodByName[p.name]) prodByName[p.name] = p; });
    var mainProc = {};
    procs.forEach(function (pc) {
      var sp = pc.spec, mills = (sp.mills || []).map(function (n) { return linesByName[n]; }).filter(Boolean);
      sp.outputs.forEach(function (o) {
        var base = { process: sp.name, recipe: sp.recipe || '', inputMaterialId: pc.input.id, kind: o.kind, share: o.share, resourceId: mills[0] ? mills[0].id : null, validFrom: null, validTo: null };
        if (o.kind === 'اصلی') {
          (o.families || []).forEach(function (fc) {
            var fm = famByCode[fc]; if (!fm) return;
            out.processYields.push(Object.assign({ id: nid('py'), outputFamilyId: fm.id, outputProductId: null }, base));
            products.forEach(function (p) { if (p.familyId === fm.id && !p._byproduct) mainProc[p.id] = { input: pc.input, share: o.share, mills: mills }; });
          });
          (o.items || []).forEach(function (nm) {
            var p = prodByName[nm]; if (!p) return;
            out.processYields.push(Object.assign({ id: nid('py'), outputFamilyId: null, outputProductId: p.id }, base));
            mainProc[p.id] = { input: pc.input, share: o.share, mills: mills };
          });
        } else if (o.kind === 'جانبی') {
          var bp = prodByName[o.item]; if (!bp) return;
          out.processYields.push(Object.assign({ id: nid('py'), outputFamilyId: null, outputProductId: bp.id }, base));
        } else out.processYields.push(Object.assign({ id: nid('py'), outputFamilyId: null, outputProductId: null }, base));
      });
    });
    // مصرف ماده ورودی خروجی اصلی از جدول بازدهی خوانده می‌شود؛ ردیف BOM همان ماده حذف می‌شود (یک منبع)
    out.bom = out.bom.filter(function (b) { var mp = mainProc[b.productId]; return !(mp && mp.input.id === b.materialId); });

    /* ---------- تقاضای «واقعی» زیربنایی (با اثر مناسبت‌های قمری) ---------- */
    function lunar(p, per) {
      var E = IBP.events, ev = p._ev;
      return (1 + (ev.ramadan || 0) * E.lunarIntensity(per, 'ramadan')) * (1 + (ev.muharram || 0) * E.lunarIntensity(per, 'muharram'));
    }
    function base(p, offset) { // بدون اثر مناسبت
      if (offset < p._launch) return 0;
      var ramp = p._launch > -999 ? Math.min(1, (offset - p._launch + 1) / 4) : 1;
      var per = J.addMonths(histPeriods[0], offset);
      return p._base * Math.pow(1 + p._growth, (offset - H) / 12) * p._season[J.month(per) - 1] * ramp;
    }
    function expected(p, offset) { return base(p, offset) * lunar(p, J.addMonths(histPeriods[0], offset)); }
    function priceAt(p, per) { return p.unitPrice * Math.pow(1 + inflation, J.diff(cycle, per)); }

    /* ---------- فروش واقعی (محصول × مشتری × ماه) ---------- */
    var epsBy = {};
    products.forEach(function (p) {
      var pool = p.intercompany ? internalCustomers.filter(function (c) { return !p._buyers || !p._buyers.length || p._buyers.indexOf(c._buyer) >= 0; }) : externalCustomers;
      if (!pool.length) pool = p.intercompany ? internalCustomers : externalCustomers;
      // B2C: هر کالا در بیشتر شعب و فروشگاه‌ها؛ B2B: هر کالا به چند مشتری صنعتی محدود
      var custs = p.intercompany ? pool : b2c
        ? R.shuffle(pool).slice(0, Math.max(4, Math.round(pool.length * R.range(0.6, 0.9))))
        : R.shuffle(pool).slice(0, R.int(2, Math.min(5, pool.length)));
      var ws = custs.map(function (c) { return c._w * R.range(0.5, 1.5); });
      histPeriods.forEach(function (per, t) {
        // B2B: سفارش مشتریان صنعتی پله‌ای است (سهم هر مشتری ماه‌به‌ماه جابه‌جا می‌شود)
        var wm = b2c ? ws : ws.map(function (w) { return w * Math.exp(0.45 * R.normal()); });
        var wsum = wm.reduce(function (a, b) { return a + b; }, 0);
        var e = expected(p, t);
        var eps = p._cannibalOf && epsBy[p._cannibalOf] ? -0.9 * epsBy[p._cannibalOf][t] + 0.03 * R.normal() : p._noise * R.normal();
        (epsBy[p.id] = epsBy[p.id] || [])[t] = eps;
        var q = p._sporadic
          ? (R() < 0.45 ? 0 : Math.max(0, Math.round(e * 1.9 * Math.exp(0.55 * R.normal() - 0.15))))
          : Math.max(0, Math.round(e * (1 + eps)));
        if (!q) return;
        var price = priceAt(p, per);
        custs.forEach(function (c, ci) {
          var cq = Math.round(q * wm[ci] / wsum);
          if (cq <= 0) return;
          out.salesActuals.push({ id: nid('sa'), period: per, productId: p.id, customerId: c.id, qty: cq, revenue: roundTo(cq * price * (1 - c._disc), 1000) });
        });
      });
    });

    /* ---------- پیش‌بینی ---------- */
    var consensusNext = {};
    products.forEach(function (p) {
      // سوابق ۱۲ ماه گذشته (lag-1): آماری بدون شناخت مناسبت‌ها، اجماعی با شناخت مناسبت و سوگیری فروش
      for (var t = H - 12; t < H; t++) {
        var per = histPeriods[t], e = expected(p, t), b = base(p, t);
        if (e <= 0) continue;
        var cyc = J.addMonths(per, -1);
        out.forecasts.push({ id: nid('fc'), version: 'آماری', cycle: cyc, period: per, productId: p.id, qty: Math.max(0, Math.round(b * (1 + (0.04 + p._noise * 0.5) * R.normal()))), method: 'تاریخی' });
        out.forecasts.push({ id: nid('fc'), version: 'اجماعی', cycle: cyc, period: per, productId: p.id, qty: Math.max(0, Math.round(e * (1 + p._bias + (0.05 + p._noise * 0.6) * R.normal()))) });
      }
      var adj = R.range(-0.03, 0.08), sd = 0.06 + p._noise * 0.6;
      consensusNext[p.id] = [];
      futPeriods.forEach(function (per, i) {
        var e = expected(p, H + i);
        var stat = Math.max(0, Math.round(e * (1 + 0.04 * R.normal())));
        var cons = Math.max(0, Math.round(stat * (1 + adj + 0.03 * R.normal())));
        consensusNext[p.id].push(cons);
        var w = sd * Math.sqrt(1 + i / 6) * 1.2816;
        out.forecasts.push({ id: nid('fc'), version: 'آماری', cycle: cycle, period: per, productId: p.id, qty: stat, lo: Math.max(0, Math.round(stat * (1 - w))), hi: Math.round(stat * (1 + w)), method: 'تاریخی' });
        out.forecasts.push({ id: nid('fc'), version: 'اجماعی', cycle: cycle, period: per, productId: p.id, qty: cons });
      });
    });

    /* ---------- مناسبت‌ها و اثر برآوردشده کارشناسی ---------- */
    var evR = { id: nid('ev'), code: 'E-RAM', name: 'ماه مبارک رمضان', kind: 'رمضان', notes: 'تاریخ از تقویم قمری ام‌القری محاسبه می‌شود' };
    var evM = { id: nid('ev'), code: 'E-MOH', name: 'دهه اول محرم (نذری)', kind: 'محرم', notes: 'روزهای ۱ تا ۱۲ محرم' };
    // کمپین و پروموشن فقط در شرکت‌های B2C
    var evC = b2c ? { id: nid('ev'), code: 'E-CMP', name: 'جشنواره فروش پاییزه', kind: 'کمپین', startPeriod: J.addMonths(cycle, 2), endPeriod: J.addMonths(cycle, 2), notes: 'تخفیف و تبلیغات سراسری' } : null;
    out.events.push(evR, evM);
    if (evC) out.events.push(evC);
    out.families.forEach(function (fam, fi) {
      var ev = fam._f.events || {};
      if (ev.ramadan) out.eventImpacts.push({ id: nid('ei'), eventId: evR.id, familyId: fam.id, uplift: Math.round(ev.ramadan * R.range(0.6, 1.3) * 20) / 20, source: 'کارشناسی' });
      if (ev.muharram) out.eventImpacts.push({ id: nid('ei'), eventId: evM.id, familyId: fam.id, uplift: Math.round(ev.muharram * R.range(0.6, 1.3) * 20) / 20, source: 'کارشناسی' });
      if (fi === 0 && evC) out.eventImpacts.push({ id: nid('ei'), eventId: evC.id, familyId: fam.id, uplift: 0.15, source: 'کارشناسی' });
    });

    /* ---------- بودجه سال مالی ---------- */
    var fsm = opts.fiscalStartMonth || 1;
    var fy = J.fiscalYear(cycle, fsm);
    J.fiscalYearPeriods(fy, fsm).forEach(function (per) {
      var off = J.diff(histPeriods[0], per);
      products.forEach(function (p) {
        if (!p._budgetK) p._budgetK = R.range(1.03, 1.12);
        var q = Math.round(expected(p, off) * p._budgetK);
        if (q <= 0) return;
        out.budgets.push({ id: nid('bg'), period: per, productId: p.id, qty: q, revenue: roundTo(q * p.unitPrice * Math.pow(1 + inflation * 0.8, J.diff(cycle, per)) * 0.94, 1000) });
      });
    });

    /* ---------- تنظیم ظرفیت خطوط ---------- */
    out.resources.forEach(function (res) {
      var hours = res.shifts * res.hoursPerShift * plant.workingDays * res.efficiency;
      var prim = out.routings.filter(function (r) { return r.resourceId === res.id && !r._alt; });
      var load = 0;
      prim.forEach(function (r) {
        var avg12 = consensusNext[r.productId].slice(0, 12).reduce(function (a, b) { return a + b; }, 0) / 12;
        load += avg12 / r._p._uph;
      });
      var k = load > 0 ? load / (res._target * hours) : 1;
      prim.forEach(function (r) { r.unitsPerHour = Math.max(0.1, Math.round(r._p._uph * k * 10) / 10); });
    });
    out.routings.forEach(function (r) {
      if (r._alt) {
        var main = out.routings.filter(function (x) { return x.productId === r.productId && !x._alt; })[0];
        r.unitsPerHour = Math.max(0.1, Math.round(main.unitsPerHour * R.range(0.7, 0.95) * 10) / 10);
      }
    });
    // آسیاب و پرس: ظرفیت بر حسب تن ماده ورودی در ساعت؛ نرخ هر محصول از جدول بازدهی
    var millIds = {};
    procs.forEach(function (pc) { (pc.spec.mills || []).forEach(function (n) { if (linesByName[n]) millIds[linesByName[n].id] = true; }); });
    out.resources.forEach(function (res) {
      if (!millIds[res.id]) return;
      var rts = out.routings.filter(function (r) { return r.resourceId === res.id && mainProc[r.productId]; });
      if (!rts.length || out.routings.some(function (r) { return r.resourceId === res.id && !r._alt && !mainProc[r.productId]; })) return;
      var w = 0, t = 0;
      rts.forEach(function (r) {
        var mp = mainProc[r.productId], kgIn = r._p.unitWeightKg / mp.share;
        var vol = r._alt ? 0.2 : consensusNext[r.productId].slice(0, 12).reduce(function (a, b) { return a + b; }, 0) / 12 + 1;
        w += vol; t += vol * r.unitsPerHour * kgIn / 1000;
      });
      res.inputTonsPerHour = Math.round(t / w * 100) / 100;
      rts.forEach(function (r) { var mp = mainProc[r.productId]; r.unitsPerHour = Math.max(0.1, Math.round(res.inputTonsPerHour * 1000 / (r._p.unitWeightKg / mp.share) * 10) / 10); });
    });

    /* ---------- موجودی ---------- */
    var asOf = lastDayIso(J.addMonths(cycle, -1));
    products.forEach(function (p) {
      var next = consensusNext[p.id][0] || 0;
      var r = R();
      var cover = r < 0.12 ? R.range(0, 0.25) : r < 0.75 ? R.range(0.4, 1.4) : r < 0.9 ? R.range(1.4, 2.6) : R.range(3, 5);
      if (p.shelfLifeDays && p.shelfLifeDays < 60) cover = Math.min(cover, p.shelfLifeDays / 60);
      var qty = Math.round(next * cover);
      var q1 = Math.round(qty * 0.75), q2 = qty - q1;
      out.inventory.push({ id: nid('iv'), productId: p.id, warehouseId: plantWh[p.plantId].fg.id, qty: dc ? q1 : qty, asOf: asOf });
      if (q2 > 0 && dc && !p.intercompany) out.inventory.push({ id: nid('iv'), productId: p.id, warehouseId: dc.id, qty: q2, asOf: asOf });
    });
    var needOf = {};
    out.bom.forEach(function (b) { needOf[b.materialId] = (needOf[b.materialId] || 0) + (consensusNext[b.productId][0] || 0) * b.qtyPer * (1 + b.scrap); });
    Object.keys(mainProc).forEach(function (pid) {
      var mp = mainProc[pid], p = products.filter(function (x) { return x.id === pid; })[0];
      needOf[mp.input.id] = (needOf[mp.input.id] || 0) + (consensusNext[pid][0] || 0) * p.unitWeightKg / mp.share;
    });
    out.materials.forEach(function (m) { if (m.madeFromId) needOf[m.madeFromId] = (needOf[m.madeFromId] || 0) + (needOf[m.id] || 0) * (m.madeFromRatio || 1); });
    out.materials.forEach(function (m) {
      var need = needOf[m.id] || 0;
      if (m.madeFromId) need *= 0.3;   // موجودی کم نیمه‌ساخته
      var oo = R() < 0.5 ? Math.round(need * R.range(0.3, 1)) : 0;
      out.materialInventory.push({
        id: nid('mi'), materialId: m.id, warehouseId: plantWh[plant.id].rm.id,
        qty: Math.round(need * R.range(0.2, 2.2)), onOrder: 0, asOf: asOf
      });
      // سفارش باز: ردیف «سفارش‌شده» با شماره سفارش و ماه ورود (برای ماده کلیدی در برنامه ورود آمده است)
      if (oo > 0 && !m.isKey && !m.madeFromId) {
        var lt = Math.max(0, Math.ceil(((m.leadTimeDays || 0) - 5) / 30));
        out.materialPurchases.push({ id: nid('mp'), materialId: m.id, period: J.addMonths(cycle, Math.max(0, lt - 1)), qty: oo, unitPrice: null, status: 'سفارش‌شده', poNumber: 'PO-' + companyCode + '-' + (4100 + out.materialPurchases.length) });
      }
    });
    // تقویم کاری: نوروز و پایان سال
    out.plants.forEach(function (pl) {
      J.range(cycle, 18).forEach(function (per) {
        var mo = J.month(per), wd = mo === 1 ? 18 : mo === 12 ? 23 : pl.workingDays;
        if (wd !== pl.workingDays) out.calendar.push({ id: nid('cl'), plantId: pl.id, period: per, workingDays: wd });
      });
    });

    /* ---------- تصمیم‌ها و اقدامات جلسه ماه قبل (برای پیگیری در بازنگری مدیریت) ---------- */
    var prevC = J.addMonths(cycle, -1);
    [
      { kind: 'تصمیم', title: 'تأیید برنامه اجماعی ' + J.label(prevC) + ' با ' + (b2c ? 'افزایش ۵٪ برای کمپین' : 'لحاظ قراردادهای جدید صنعتی'), area: 'تقاضا', owner: 'مدیر فروش', due: 3, status: 'انجام شد', priority: 'بالا' },
      { kind: 'اقدام', title: 'بررسی اضافه‌کاری ' + (out.resources[0] ? out.resources[0].name : 'خط اصلی') + ' برای پوشش اوج فصلی', area: 'تأمین', owner: 'مدیر تولید', due: 20, status: 'در حال انجام', priority: 'بالا' },
      { kind: 'اقدام', title: 'کاهش موجودی مازاد محصولات کم‌گردش', area: 'تأمین', owner: 'مدیر زنجیره تأمین', due: -5, status: 'باز', priority: 'متوسط' },
      { kind: 'ریسک', title: b2c ? 'افزایش قیمت مواد بسته‌بندی و اثر بر حاشیه' : 'نوسان قیمت نهاده‌های وارداتی', area: 'مالی', owner: 'مدیر مالی', due: 25, status: 'باز', priority: 'متوسط' }
    ].forEach(function (a) {
      out.actions.push({ id: nid('ac'), cycle: prevC, kind: a.kind, title: a.title, area: a.area, owner: a.owner, dueDate: a.due < 0 ? iso(prevC, 28 + a.due) : iso(cycle, Math.max(1, Math.min(28, 10 + a.due))), priority: a.priority, status: a.status, note: '' });
    });

    /* ---------- چرخه IBP ---------- */
    out.cycleSteps = cycleSteps(cycle).map(function (s) { s.id = nid('cs'); return s; });

    var flowRev = flowExtras(out, tpl, { R: R, nid: nid, cycle: cycle, consensusNext: consensusNext, needOf: needOf, b2c: b2c, products: products });

    Object.keys(out).forEach(function (k) {
      out[k].forEach(function (r) { Object.keys(r).forEach(function (f) { if (f.charAt(0) === '_') delete r[f]; }); });
    });
    classify(out.products, out.salesActuals, histPeriods.slice(-12), opts.thresholds);

    return {
      data: out,
      settings: Object.assign({ companyName: opts.companyName || tpl.company, companyCode: companyCode, industry: tpl.name, templateId: tpl.id, businessModel: tpl.model || 'B2C', cyclePeriod: cycle, historyMonths: H, horizonMonths: F, priceInflation: inflation, displayScale: 1e9 },
        flowSettings(tpl, flowRev))
    };
  }

  /**
   * داده نمونه چرخه ساده IBP: پروموشن و طرح فروش، نظر ذینفعان، برنامه ورود ماده کلیدی، اقلام منابع و مصارف و تسهیلات
   */
  function flowExtras(out, tpl, x) {
    var R = x.R, nid = x.nid, cycle = x.cycle, fut12 = J.range(cycle, 12);
    var fams = out.families.filter(function (f) { return !/درون‌گروهی|جانبی/.test(f.name); });
    var main = fams[0] || out.families[0], second = fams[1] || main;
    // پروموشن و طرح فروش
    if (main) out.promotions.push({ id: nid('pm'), name: x.b2c ? 'جشنواره فروش ' + main.name : 'طرح فروش قراردادی ' + main.name, kind: x.b2c ? 'پروموشن' : 'طرح فروش',
      familyId: main.id, productId: null, startPeriod: J.addMonths(cycle, 1), endPeriod: J.addMonths(cycle, 2), uplift: x.b2c ? 0.12 : 0.08, priceEffect: x.b2c ? -0.04 : -0.02, active: true, note: '' });
    if (second) out.promotions.push({ id: nid('pm'), name: x.b2c ? 'طرح تشویقی نمایندگان ' + second.name : 'ورود به مشتریان صنعتی جدید', kind: x.b2c ? 'طرح فروش' : 'ورود به بازار جدید',
      familyId: second.id, productId: null, startPeriod: J.addMonths(cycle, 4), endPeriod: J.addMonths(cycle, 6), uplift: x.b2c ? 0.08 : 0.06, priceEffect: x.b2c ? -0.02 : 0, active: true, note: '' });
    // نظر ذینفعان
    out.demandInputs.push({ id: nid('di'), role: 'مدیر فروش', familyId: main ? main.id : null, productId: null, startPeriod: cycle, endPeriod: J.addMonths(cycle, 2), method: 'درصد تغییر', value: 0.05, reason: 'سفارش‌های تأییدشده مشتریان کلیدی', active: true });
    out.demandInputs.push({ id: nid('di'), role: 'مدیرعامل', familyId: null, productId: null, startPeriod: J.addMonths(cycle, 6), endPeriod: J.addMonths(cycle, 11), method: 'درصد تغییر', value: -0.03, reason: 'احتیاط به‌دلیل شرایط بازار و نقدینگی', active: true });
    // برنامه ورود ماده کلیدی (حدود ۹۰ تا ۱۰۵٪ نیاز برنامه، با یک ماه کمبود)
    var keys = out.materials.filter(function (m) { return m.isKey; });
    keys.forEach(function (m) {
      var monthly = (x.needOf[m.id] || 0);
      var short = R.int(3, 8), tight = tpl.code === 'ZNM';   // زرنام: ذرت کمتر از تقاضا تا تخصیص تناژ دیده شود
      fut12.forEach(function (per, i) {
        var f = i === short ? 0.55 : tight ? R.range(0.72, 0.86) : R.range(0.9, 1.08);
        var stt = i < 2 ? 'قطعی' : i < 4 ? 'سفارش‌شده' : 'برنامه‌ای';
        out.materialPurchases.push({ id: nid('mp'), materialId: m.id, period: per, qty: roundTo(monthly * f, 1000), unitPrice: roundTo(m.unitCost * Math.pow(1.02, i), 100), status: stt, poNumber: stt === 'برنامه‌ای' ? '' : 'PO-' + tpl.code + '-' + (5000 + i) + '-' + m.code });
      });
    });
    // منابع و مصارف: مقیاس از فروش ماهانه برنامه
    var rev = 0;
    x.products.forEach(function (p) { rev += (x.consensusNext[p.id][0] || 0) * (p.unitPrice || 0); });
    var r = function (k) { return roundTo(rev * k, 1e8); };
    [
      { name: 'حقوق و دستمزد', direction: 'مصارف', category: 'حقوق و دستمزد', amount: r(0.06), growth: 0.015 },
      { name: 'سربار و نگهداری کارخانه', direction: 'مصارف', category: 'سربار تولید', amount: r(0.03), growth: 0.02 },
      { name: 'انرژی (برق، گاز، آب)', direction: 'مصارف', category: 'انرژی و آب', amount: r(0.018), growth: 0.02 },
      { name: 'هزینه‌های اداری، فروش و توزیع', direction: 'مصارف', category: 'هزینه‌های اداری و فروش', amount: r(0.04), growth: 0.015 },
      { name: 'مالیات و عوارض', direction: 'مصارف', category: 'مالیات و عوارض', amount: r(0.12), growth: 0, frequency: 'فصلی (هر ۳ ماه)', startPeriod: J.addMonths(cycle, 2) },
      { name: 'خرید ماشین‌آلات (طرح توسعه)', direction: 'مصارف', category: 'سرمایه‌ای', amount: r(0.35), growth: 0, frequency: 'یک‌باره', startPeriod: J.addMonths(cycle, 5) },
      { name: 'فروش ضایعات و اقلام جانبی', direction: 'منابع', category: 'سایر منابع', amount: r(0.004), growth: 0 }
    ].forEach(function (c) {
      out.cashItems.push(Object.assign({ id: nid('ci'), frequency: 'ماهانه', startPeriod: null, endPeriod: null, note: '' }, c));
    });
    out.loans.push({ id: nid('ln'), name: 'تسهیلات سرمایه در گردش (بانک ملت)', principal: r(1.2), drawPeriod: J.addMonths(cycle, -5), annualRate: 0.23, termMonths: 12, graceMonths: 0, method: 'اقساط مساوی', note: 'دریافت‌شده' });
    out.loans.push({ id: nid('ln'), name: 'تسهیلات خرید ماده اولیه (بانک صادرات)', principal: r(0.9), drawPeriod: J.addMonths(cycle, 2), annualRate: 0.24, termMonths: 9, graceMonths: 3, method: 'اقساط مساوی', note: 'در حال اخذ' });
    return rev;
  }
  function flowSettings(tpl, rev) {
    var plan = (tpl.plan && tpl.plan.mode) || 'demand';
    var cashShare = tpl.model === 'B2C' ? 0.2 : 0.3;
    return { planMode: plan, openingCash: roundTo(rev * 0.35, 1e8), minCash: roundTo(rev * 0.15, 1e8), cashSalesShare: cashShare,
      openingAR: roundTo(rev * (1 - cashShare) * 1.2, 1e8), openingAP: roundTo(rev * 0.4, 1e8) };
  }

  var STEPS = [
    { name: 'جمع‌آوری داده و بستن ماه', owner: 'کارشناس برنامه‌ریزی', day: 3 },
    { name: 'بازنگری پورتفوی محصول', owner: 'مدیر محصول', day: 6 },
    { name: 'بازنگری تقاضا', owner: 'مدیر فروش و بازاریابی', day: 10 },
    { name: 'بازنگری تأمین', owner: 'مدیر زنجیره تأمین', day: 15 },
    { name: 'تطبیق یکپارچه و مالی', owner: 'مدیر مالی', day: 20 },
    { name: 'جلسه بازنگری مدیریت (MBR)', owner: 'مدیرعامل', day: 25 }
  ];

  function cycleSteps(cycle) {
    var today = J.today(), cur = J.period(today.jy, today.jm);
    return STEPS.map(function (s, i) {
      var status = 'انجام نشده';
      if (cycle < cur) status = 'تکمیل';
      else if (cycle === cur) {
        if (s.day < today.jd - 1) status = i === 2 && today.jd < 20 ? 'تأخیر' : 'تکمیل';
        else if (s.day <= today.jd + 3) status = 'در حال انجام';
      }
      return { cycle: cycle, order: i + 1, name: s.name, owner: s.owner, dueDate: iso(cycle, s.day), status: status, notes: '' };
    });
  }

  /** کلاس‌بندی ABC (سهم تجمعی فروش ریالی) و XYZ (ضریب تغییرات تقاضا) */
  function classify(products, sales, periods, th) {
    th = th || (IBP.store ? { a: IBP.store.settings().abcA, b: IBP.store.settings().abcB, x: IBP.store.settings().xyzX, y: IBP.store.settings().xyzY } : {});
    var tA = th.a || 0.8, tB = th.b || 0.95, tX = th.x || 0.2, tY = th.y || 0.5;
    var set = new Set(periods), rev = {}, q = {};
    sales.forEach(function (s) {
      if (!set.has(s.period)) return;
      rev[s.productId] = (rev[s.productId] || 0) + s.revenue;
      var m = q[s.productId] = q[s.productId] || {};
      m[s.period] = (m[s.period] || 0) + s.qty;
    });
    var total = Object.keys(rev).reduce(function (a, k) { return a + rev[k]; }, 0) || 1;
    var sorted = products.slice().sort(function (a, b) { return (rev[b.id] || 0) - (rev[a.id] || 0); });
    var cum = 0;
    sorted.forEach(function (p) {
      cum += (rev[p.id] || 0) / total;
      var before = cum - (rev[p.id] || 0) / total;
      p.abc = !rev[p.id] ? 'C' : before < tA ? 'A' : before < tB ? 'B' : 'C';
      var vals = periods.map(function (per) { return (q[p.id] || {})[per] || 0; });
      var mean = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
      var sd = Math.sqrt(vals.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / vals.length);
      var cv = mean > 0 ? sd / mean : 9;
      p.xyz = cv <= tX ? 'X' : cv <= tY ? 'Y' : 'Z';
    });
  }

  /** تولید و ذخیره در store (پایگاه داده شرکت جاری) */
  function load(opts) {
    var S = IBP.store;
    var prev = Object.assign({}, S.settings());
    opts = Object.assign({ companyName: prev.companyName, companyCode: prev.companyCode }, opts || {});
    var res = generate(opts);
    S.clearAll();
    Object.keys(res.data).forEach(function (k) { S.replaceAll(k, res.data[k], { silent: true }); });
    S.saveSettings(Object.assign(prev, res.settings, { fiscalStartMonth: opts.fiscalStartMonth || prev.fiscalStartMonth || 1 }));
    S.setMeta('seeded', { at: new Date().toISOString(), templateId: res.settings.templateId });
    S.touch();
    return S.flush().then(function () { return res; });
  }

  IBP.seed = { generate: generate, load: load, classify: classify, cycleSteps: cycleSteps, rng: rng };
})(window.IBP = window.IBP || {});
