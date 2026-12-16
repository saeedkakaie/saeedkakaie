/*
 * هسته مشترک محاسبات برنامه‌ریزی (یک منبع برای همه صفحه‌ها).
 *
 *  - جدول بازدهی فرایند (هم‌محصولی): ورودی × سهم = خروجی اصلی، جانبی و افت؛ جمع سهم‌ها ۱۰۰٪
 *      BOM مؤثر: مصرف ماده ورودی برای هر واحد خروجی اصلی = وزن واحد ÷ سهم اصلی (جایگزین ردیف BOM همان ماده)
 *      خروجی جانبی (سبوس، کنجاله، گلوتن، جوانه …) برنامه تولید جدا ندارد؛ از ورودی فرایند به دست می‌آید
 *  - ردیف‌های برنامه ورود مواد: «سفارش‌شده» و «قطعی» = دریافت قطعی برای همه مواد؛ «برنامه‌ای» فقط برای ماده کلیدی
 *      سفارش در راه (onOrder) فقط وقتی خوانده می‌شود که ردیف «سفارش‌شده» برای آن ماده نباشد (بدون شمارش دوباره)
 *  - قاعده سفارش: حداقل سفارش (MOQ) کف مقدار است؛ مضرب سفارش جداگانه گرد می‌کند
 *  - ذخیره اطمینان (یک تابع برای همه): z × √((L+R)·σd² + d̄²·σL²)
 *  - تقویم کاری ماهانه و ظرفیت هر منبع در هر ماه
 *  - تاریخ موجودی (asOf): سهم باقی‌مانده تقاضای ماه جاری و هشدارها
 *  - اثر انگشت ورودی‌ها برای نتیجه‌های ذخیره‌شده
 */
(function (IBP) {
  'use strict';

  var J = IBP.jalali, S = IBP.store;
  var memo = { v: -1 };
  function cached(key, fn) {
    if (memo.v !== S.version) memo = { v: S.version };
    if (!(key in memo)) memo[key] = fn();
    return memo[key];
  }
  function zeros(n) { return new Array(n).fill(0); }
  function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] || 0; return s; }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d || 0); }

  /* ---------------- زمان تأمین و قاعده سفارش ---------------- */
  /** ماه ورود زودترین سفارش جدید (۰ = همین ماه) */
  function ltMonths(days) { return Math.max(0, Math.ceil(((days || 0) - 5) / 30)); }
  /** مقدار سفارش: کف MOQ، سپس گرد به مضرب سفارش */
  function orderQty(need, moq, mult) {
    if (!(need > 1e-9)) return 0;
    var q = Math.max(need, moq > 0 ? moq : 0);
    if (mult > 0) q = Math.ceil(q / mult - 1e-9) * mult;
    return q;
  }
  function reviewDays(m) {
    if (m && m.reviewDays !== undefined && m.reviewDays !== null && m.reviewDays !== '') return num(m.reviewDays);
    var st = S.settings();
    return st.materialReviewDays !== undefined ? num(st.materialReviewDays) : 30;
  }
  function leadDays(m) {
    var sup = m && m.supplierId ? S.get('suppliers', m.supplierId) : null;
    return { L: num(m.leadTimeDays, sup ? sup.leadTimeDays : 0), sL: num(m.leadTimeStdDays, sup ? sup.leadTimeStdDays : 0) };
  }

  /* ---------------- ذخیره اطمینان (یک تابع برای همه) ---------------- */
  /** SS = z × √((L+R)·σd² + d̄²·σL²) ؛ L، R و σL بر حسب ماه؛ σd و d̄ ماهانه */
  function safetyStock(z, d, sd, L, sL, R) {
    return z * Math.sqrt(Math.max(0, (L || 0) + (R || 0)) * sd * sd + d * d * (sL || 0) * (sL || 0));
  }

  /* ---------------- تقویم و ظرفیت ---------------- */
  function workingDays(plantId, period) {
    return cached('wd:' + plantId + ':' + period, function () {
      var c = S.all('calendar').filter(function (x) { return x.plantId === plantId && x.period === period; })[0];
      if (c && c.workingDays !== undefined && c.workingDays !== null) return num(c.workingDays);
      var plant = S.get('plants', plantId);
      return plant && plant.workingDays ? plant.workingDays : 25;
    });
  }
  /** ساعت در دسترس منبع در یک ماه (بدون ماه = روز کاری پیش‌فرض کارخانه) */
  function resourceHours(res, period) {
    var days = period ? workingDays(res.plantId, period) : (function () { var p = S.get('plants', res.plantId); return p && p.workingDays ? p.workingDays : 25; })();
    return (res.shifts || 1) * (res.hoursPerShift || 8) * days * (res.efficiency || 1);
  }

  /* ---------------- جدول بازدهی و BOM مؤثر ---------------- */
  function toInputUnits(kg, m) { return m && m.uom === 'تن' ? kg / 1000 : kg; }
  function valid(y, per) { return (!y.validFrom || per >= y.validFrom) && (!y.validTo || per <= y.validTo); }

  /**
   * مدل فرایندها برای یک ماه: هر فرایند (نام + دستور + ماده ورودی) با سهم اصلی، خروجی‌های جانبی و افت.
   * mainOf[productId] = فرایند؛ byOf[productId] = [{proc, share}]
   */
  function model(period) {
    period = period || (IBP.analytics ? IBP.analytics.ctx().cycle : 0);
    return cached('pm:' + period, function () {
      var rows = S.all('processYields').filter(function (y) { return valid(y, period); });
      var procs = {}, errors = [];
      rows.forEach(function (y) {
        var k = (y.process || '') + '|' + (y.recipe || '') + '|' + (y.inputMaterialId || '');
        var p = procs[k] = procs[k] || { key: k, name: y.process, recipe: y.recipe || '', inputMaterialId: y.inputMaterialId, resourceId: null, main: null, mainProducts: [], byproducts: [], loss: 0, rows: [] };
        p.rows.push(y);
        if (y.resourceId) p.resourceId = y.resourceId;
        var sh = num(y.share);
        if (y.kind === 'افت') p.loss += sh;
        else if (y.kind === 'جانبی') { if (y.outputProductId) p.byproducts.push({ productId: y.outputProductId, share: sh }); }
        else {
          if (p.main !== null && Math.abs(p.main - sh) > 1e-9) errors.push({ process: p.name, text: 'سهم خروجی اصلی فرایند «' + p.name + '» در ردیف‌ها یکسان نیست' });
          p.main = sh;
          var prods = y.outputProductId ? [y.outputProductId] : S.all('products').filter(function (x) { return x.familyId === y.outputFamilyId; }).map(function (x) { return x.id; });
          prods.forEach(function (pid) { if (p.mainProducts.indexOf(pid) < 0) p.mainProducts.push(pid); });
        }
      });
      var list = Object.keys(procs).map(function (k) { return procs[k]; });
      var mainOf = {}, byOf = {};
      list.forEach(function (p) {
        var tot = (p.main || 0) + p.byproducts.reduce(function (a, b) { return a + b.share; }, 0) + p.loss;
        p.total = tot;
        if (Math.abs(tot - 1) > 1e-6) errors.push({ process: p.name, text: 'جمع سهم‌های فرایند «' + p.name + (p.recipe ? ' / ' + p.recipe : '') + '» ' + Math.round(tot * 1000) / 10 + '٪ است (باید ۱۰۰٪ باشد)' });
        if (!(p.main > 0)) { errors.push({ process: p.name, text: 'فرایند «' + p.name + '» خروجی اصلی ندارد' }); return; }
        p.mainProducts.forEach(function (pid) { if (!mainOf[pid]) mainOf[pid] = p; });
        p.byproducts.forEach(function (b) { (byOf[b.productId] = byOf[b.productId] || []).push({ proc: p, share: b.share }); });
      });
      // کالایی که هم خروجی اصلی و هم جانبی است، خروجی اصلی حساب می‌شود
      Object.keys(mainOf).forEach(function (pid) { delete byOf[pid]; });
      return { period: period, processes: list, mainOf: mainOf, byOf: byOf, errors: errors };
    });
  }
  function isByproduct(pid, period) { return !!model(period).byOf[pid]; }
  /** مصرف ماده ورودی فرایند برای یک واحد خروجی اصلی (به واحد ماده) */
  function inputPerUnit(p, proc) {
    var m = S.get('materials', proc.inputMaterialId);
    return toInputUnits((p.unitWeightKg || 0) / proc.main, m);
  }

  /** BOM مؤثر: ردیف‌های BOM + مصرف ماده فرایند برای خروجی اصلی؛ خروجی جانبی ماده ورودی مصرف نمی‌کند */
  function bom(period) {
    period = period || (IBP.analytics ? IBP.analytics.ctx().cycle : 0);
    return cached('bom:' + period, function () {
      var md = model(period), out = [];
      var inputs = {};
      md.processes.forEach(function (p) { inputs[p.inputMaterialId] = true; });
      S.all('bom').forEach(function (b) {
        var mp = md.mainOf[b.productId];
        if (mp && b.materialId === mp.inputMaterialId) return;           // جایگزین با جدول بازدهی
        if (md.byOf[b.productId] && inputs[b.materialId]) return;        // محصول جانبی: ماده ورودی فرایند را مصرف نمی‌کند
        out.push(b);
      });
      Object.keys(md.mainOf).forEach(function (pid) {
        var p = S.get('products', pid), proc = md.mainOf[pid];
        if (!p || !proc.main) return;
        out.push({ id: 'py:' + pid, productId: pid, materialId: proc.inputMaterialId, qtyPer: inputPerUnit(p, proc), scrap: 0, process: proc.key });
      });
      return out;
    });
  }

  /**
   * هم‌محصولی و موازنه جرم: از برنامه تولید خروجی‌های اصلی، ورودی هر فرایند و خروجی جانبی و افت.
   * production: {productId: [ماهانه به واحد محصول]}؛ demand: {productId: [ماهانه]} برای موازنه محصول جانبی
   */
  function coproducts(periods, production, demand) {
    var T = periods.length, procs = {}, byp = {};
    periods.forEach(function (per, t) {
      var md = model(per);
      md.processes.forEach(function (p) {
        if (!(p.main > 0)) return;
        var x = procs[p.key] = procs[p.key] || { key: p.key, name: p.name, recipe: p.recipe, inputMaterialId: p.inputMaterialId, input: zeros(T), inputKg: zeros(T), loss: zeros(T), outputs: {} };
        var inKg = 0;
        p.mainProducts.forEach(function (pid) {
          var pr = production[pid]; if (!pr || !(pr[t] > 0)) return;
          var prod = S.get('products', pid); if (!prod) return;
          var kg = pr[t] * (prod.unitWeightKg || 0);
          inKg += kg / p.main;
          var o = x.outputs[pid] = x.outputs[pid] || { productId: pid, product: prod, kind: 'اصلی', qty: zeros(T) };
          o.qty[t] += kg;
        });
        var m = S.get('materials', p.inputMaterialId);
        x.inputKg[t] += inKg;
        x.input[t] += inKg;
        x.loss[t] += inKg * p.loss;
        p.byproducts.forEach(function (b) {
          var prod = S.get('products', b.productId); if (!prod) return;
          var o = x.outputs[b.productId] = x.outputs[b.productId] || { productId: b.productId, product: prod, kind: 'جانبی', qty: zeros(T) };
          o.qty[t] += inKg * b.share;
          var bb = byp[b.productId] = byp[b.productId] || { product: prod, supplyKg: zeros(T) };
          bb.supplyKg[t] += inKg * b.share;
        });
        x.material = m;
      });
    });
    var processes = Object.keys(procs).map(function (k) { var p = procs[k]; p.outputs = Object.keys(p.outputs).map(function (q) { return p.outputs[q]; }); return p; });
    var supply = {};
    var byproducts = Object.keys(byp).map(function (pid) {
      var b = byp[pid], w = b.product.unitWeightKg || 1;
      var sup = b.supplyKg.map(function (kg) { return kg / w; });
      supply[pid] = sup;
      var dem = (demand && demand[pid]) || zeros(T);
      return { product: b.product, supply: sup, demand: dem, balance: sup.map(function (q, t) { return q - (dem[t] || 0); }),
        supplyTons: sum(b.supplyKg) / 1000, demandTons: sum(dem) * w / 1000 };
    });
    return { processes: processes, byproducts: byproducts, supplyByProduct: supply, errors: model(periods[0]).errors };
  }

  /* ---------------- برنامه ورود مواد (یک منبع) ---------------- */
  var FIRM = { 'سفارش‌شده': 1, 'قطعی': 1 };
  /**
   * برای هر ماده: firm (سفارش‌شده/قطعی)، planned (برنامه‌ای)، price (قیمت ردیف) و سفارش در راه قدیمی.
   * سفارش در راه (materialInventory.onOrder) فقط اگر هیچ ردیف «سفارش‌شده» از ماه جاری به بعد نباشد،
   * در ماه «زمان تأمین − ۱» اضافه می‌شود.
   */
  function supplyLines(periods) {
    var T = periods.length, key = 'sl:' + periods[0] + ':' + T;
    return cached(key, function () {
      var out = {}, idx = {};
      periods.forEach(function (p, i) { idx[p] = i; });
      function get(mid) { return out[mid] = out[mid] || { firm: zeros(T), planned: zeros(T), price: new Array(T).fill(null), lines: [], ordered: false, onOrder: 0, onOrderAt: -1, ignoredOnOrder: 0 }; }
      S.all('materialPurchases').forEach(function (x) {
        if (x.status === 'سفارش‌شده' && x.period >= periods[0]) get(x.materialId).ordered = true;
        var t = idx[x.period];
        if (t === undefined) return;
        var o = get(x.materialId), q = num(x.qty);
        if (FIRM[x.status]) o.firm[t] += q; else o.planned[t] += q;
        if (x.unitPrice && o.price[t] === null) o.price[t] = num(x.unitPrice);
        o.lines.push(x);
      });
      var oo = {};
      S.all('materialInventory').forEach(function (x) { if (x.onOrder > 0) oo[x.materialId] = (oo[x.materialId] || 0) + num(x.onOrder); });
      Object.keys(oo).forEach(function (mid) {
        var o = get(mid), m = S.get('materials', mid);
        if (o.ordered) { o.ignoredOnOrder = oo[mid]; return; }
        var t = Math.min(T - 1, Math.max(0, ltMonths(m ? leadDays(m).L : 0) - 1));
        o.onOrder = oo[mid]; o.onOrderAt = t;   // جدا از firm نگه داشته می‌شود تا دوبار شمرده نشود
      });
      return out;
    });
  }
  /** قیمت خرید ماده در ماه t: قیمت ردیف برنامه خرید، وگرنه قیمت پایه × تورم ماهانه بهای مواد */
  function materialPrice(m, t, rowPrice) {
    if (rowPrice) return rowPrice;
    var st = S.settings(), inf = st.costInflation !== undefined ? num(st.costInflation) : 0.02;
    return (m.unitCost || 0) * Math.pow(1 + inf, t);
  }

  /* ---------------- ضرایب مصرف مواد پایه (با باز کردن مواد نیمه‌ساخته) ---------------- */
  /** productId → {materialId: مصرف هر واحد} برای مواد خریدنی (نیمه‌ساخته به ماده مبنا تبدیل می‌شود) */
  function baseCoefficients(period) {
    return cached('coef:' + (period || ''), function () {
      var mats = {};
      S.all('materials').forEach(function (m) { mats[m.id] = m; });
      function conv(mid, depth) {
        var out = {}, m = mats[mid];
        if (!m || depth > 6) return out;
        if (!m.madeFromId) { out[mid] = 1; return out; }
        var sub = conv(m.madeFromId, depth + 1);
        Object.keys(sub).forEach(function (k) { out[k] = sub[k] * (m.madeFromRatio || 1); });
        return out;
      }
      var coef = {};
      bom(period).forEach(function (b) {
        var c = conv(b.materialId, 0);
        Object.keys(c).forEach(function (k) {
          var row = coef[b.productId] = coef[b.productId] || {};
          row[k] = (row[k] || 0) + (b.qtyPer || 0) * (1 + (b.scrap || 0)) * c[k];
        });
      });
      return coef;
    });
  }
  /** موجودی هر ماده خریدنی + موجودی نیمه‌ساخته‌های آن به معادل ماده مبنا */
  function materialStock() {
    return cached('mstock', function () {
      var on = {};
      S.all('materialInventory').forEach(function (x) { on[x.materialId] = (on[x.materialId] || 0) + num(x.qty); });
      var out = {};
      Object.keys(on).forEach(function (mid) {
        var m = S.get('materials', mid), ratio = 1, depth = 0, id = mid;
        while (m && m.madeFromId && depth < 6) { ratio *= m.madeFromRatio || 1; id = m.madeFromId; m = S.get('materials', id); depth++; }
        out[id] = (out[id] || 0) + on[mid] * ratio;
      });
      return out;
    });
  }

  /* ---------------- تاریخ موجودی ---------------- */
  function isoToJ(iso) {
    if (!iso) return null;
    var p = String(iso).slice(0, 10).split('-').map(Number);
    if (p.length < 3 || !p[0]) return null;
    return J.toJalali(p[0], p[1], p[2]);
  }
  /**
   * تاریخ موجودی محصولات و مواد: سهم باقی‌مانده ماه جاری و هشدارها.
   * اگر موجودی وسط ماه جاری شمارش شده، فقط تقاضای روزهای باقی‌مانده آن ماه برنامه‌ریزی می‌شود.
   */
  function asOfInfo(cycle) {
    return cached('asof:' + cycle, function () {
      var warnings = [], count = {};
      function scan(ent, label) {
        var c = {};
        S.all(ent).forEach(function (x) { if (x.asOf) c[x.asOf] = (c[x.asOf] || 0) + 1; });
        var keys = Object.keys(c).sort(function (a, b) { return c[b] - c[a]; });
        if (keys.length > 1) warnings.push({ level: 'warning', text: 'تاریخ موجودی ' + label + ' یکسان نیست (' + keys.length + ' تاریخ مختلف)؛ همه رکوردها باید در یک تاریخ شمارش شوند', dates: keys });
        keys.forEach(function (k) { count[k] = (count[k] || 0) + c[k]; });
        return keys[0] || null;
      }
      var prodDate = scan('inventory', 'محصولات'), matDate = scan('materialInventory', 'مواد');
      if (prodDate && matDate && prodDate !== matDate) warnings.push({ level: 'warning', text: 'تاریخ موجودی محصولات (' + J.isoToJalaliStr(prodDate) + ') با تاریخ موجودی مواد (' + J.isoToJalaliStr(matDate) + ') فرق دارد' });
      var date = prodDate || matDate, fraction = 1;
      if (date) {
        var j = isoToJ(date);
        if (j) {
          var per = J.period(j.jy, j.jm), len = J.monthLength(j.jy, j.jm);
          if (per === cycle) fraction = Math.max(0, (len - j.jd) / len);
          else if (per > cycle) warnings.push({ level: 'warning', text: 'تاریخ موجودی (' + J.isoToJalaliStr(date) + ') بعد از ماه جاری برنامه است' });
          else if (J.diff(per, cycle) > 1 || (J.diff(per, cycle) === 1 && j.jd < len - 3)) warnings.push({ level: 'warning', text: 'تاریخ موجودی قدیمی است (' + J.isoToJalaliStr(date) + ')؛ موجودی را به‌روز کنید' });
        }
      }
      return { date: date, fraction: fraction, warnings: warnings };
    });
  }

  /* ---------------- اثر انگشت ---------------- */
  function fingerprint(obj) {
    var s = typeof obj === 'string' ? obj : JSON.stringify(obj, function (k, v) { return typeof v === 'number' ? Math.round(v * 1000) / 1000 : v; });
    var h1 = 0x811c9dc5, h2 = 0x01000193;
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 + c, 2246822519) ^ (h2 >>> 13); }
    return (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16) + ':' + s.length;
  }

  /* ---------------- انتقال داده قدیمی ---------------- */
  /**
   * سفارش در راه ثبت‌شده در موجودی مواد (روش قدیمی) به ردیف «سفارش‌شده» برنامه ورود منتقل می‌شود
   * تا یک منبع داشته باشد. مقدار از بین نمی‌رود؛ فقط جابه‌جا می‌شود.
   */
  function migrate() {
    var cycle = S.settings().cyclePeriod || J.currentPeriod(), moved = 0;
    var ordered = {};
    S.all('materialPurchases').forEach(function (x) { if (x.status === 'سفارش‌شده' && x.period >= cycle) ordered[x.materialId] = true; });
    var add = [], inv = [];
    S.all('materialInventory').forEach(function (x) {
      if (!(x.onOrder > 0)) return;
      inv.push(x);
      if (ordered[x.materialId]) return;   // ردیف سفارش موجود است؛ در محاسبه نادیده گرفته و هشدار داده می‌شود
      var m = S.get('materials', x.materialId);
      var per = J.addMonths(cycle, Math.max(0, ltMonths(m ? leadDays(m).L : 0) - 1));
      add.push({ id: S.uid(), materialId: x.materialId, period: per, qty: num(x.onOrder), status: 'سفارش‌شده', poNumber: 'سفارش باز (انتقال از موجودی مواد)', unitPrice: null });
    });
    if (!add.length) return 0;
    var keepIds = {};
    add.forEach(function (a) { keepIds[a.materialId] = true; });
    S.replaceAll('materialPurchases', S.all('materialPurchases').concat(add));
    S.replaceAll('materialInventory', S.all('materialInventory').map(function (x) { return keepIds[x.materialId] && x.onOrder > 0 ? Object.assign({}, x, { onOrder: 0 }) : x; }));
    moved = add.length;
    return moved;
  }

  /**
   * خطای نسبی پیش‌بینی محصول (برای ذخیره اطمینان): RMSE نسبی آزمون گذشته؛ در نبود آن
   * ضریب تغییرات فروش ۱۲ ماه گذشته پس از حذف فصلی‌بودن (تقسیم بر میانگین همان ماه سال‌های قبل).
   */
  function relError(p, cycle) {
    return cached('re:' + cycle + ':' + p.id, function () {
      var run = S.meta('statRun');
      var rp = run && run.cycle === cycle && run.products ? run.products[p.id] : null;
      var rel = null;
      if (rp) { var mt = rp.metrics && rp.metrics[rp.method]; rel = mt && mt.rmse !== null && mt.rmse !== undefined ? mt.rmse : rp.score; }
      if (rel === null || rel === undefined || !isFinite(rel)) {
        var J = IBP.jalali, si = IBP.analytics.salesIndex();
        var q = function (per) { var m = si.get(per), v = m && m.get(p.id); return v ? (v.adjustedQty !== undefined && v.adjustedQty !== null ? v.adjustedQty : v.qty) : 0; };
        var hist = J.range(J.addMonths(cycle, -36), 36).map(q);
        var last = hist.slice(24), mu = sum(last) / 12;
        if (!(mu > 0)) rel = 0.3;
        else {
          // شاخص فصلی هر ماه از سال‌های قبل (در صورت وجود)
          var ys = last.map(function (v, i) {
            var prev = [hist[i], hist[i + 12]].filter(function (x) { return x > 0; });
            var base = sum(hist.slice(0, 24)) / 24;
            if (prev.length < 2 || !(base > 0)) return v;
            var si2 = (sum(prev) / prev.length) / base;
            return si2 > 0 ? v / si2 : v;
          });
          var m2 = sum(ys) / 12, sd = Math.sqrt(ys.reduce(function (a, v) { return a + (v - m2) * (v - m2); }, 0) / 12);
          rel = m2 > 0 ? Math.min(1, sd / m2) : 0.3;
        }
      }
      return Math.max(0.03, Math.min(1.2, rel));
    });
  }

  IBP.pc = {
    relError: relError,
    ltMonths: ltMonths, orderQty: orderQty, reviewDays: reviewDays, leadDays: leadDays, safetyStock: safetyStock,
    workingDays: workingDays, resourceHours: resourceHours,
    model: model, bom: bom, isByproduct: isByproduct, inputPerUnit: inputPerUnit, coproducts: coproducts,
    supplyLines: supplyLines, materialPrice: materialPrice, baseCoefficients: baseCoefficients, materialStock: materialStock,
    asOfInfo: asOfInfo, fingerprint: fingerprint, migrate: migrate
  };
})(window.IBP = window.IBP || {});
