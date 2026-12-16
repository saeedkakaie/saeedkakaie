/*
 * چرخه ساده و یکپارچه IBP (نسخه ۱٫۱): موتور محاسبه همه مراحل، از تقاضا تا جریان نقدینگی — یک منبع برای همه صفحه‌ها.
 *
 * دو نوع کسب‌وکار:
 *   ماده‌محور (supply)  — زرنام (ذرت)، زرماکارون (آرد)، روغن (جوانه و روغن خام)، آرد زر و مهستان (گندم):
 *       موجودی و برنامه ورود «ماده کلیدی» سقف تناژ قابل تولید را می‌سازد؛ تقاضای تأییدشده درون این سقف
 *       بین محصولات تخصیص داده می‌شود.
 *   تقاضامحور (demand)  — زرکام: از تقاضای نهایی به نیاز تولید و مواد می‌رسیم.
 *
 * زنجیره محاسبه:
 *   ۱) پیش‌بینی پایه (آماری) با چرخه عمر: پیش از تاریخ معرفی صفر، محصول جدید از محصول مشابه با شیب رشد،
 *      پس از تاریخ توقف به محصول جایگزین منتقل می‌شود
 *   ۲) لایه تجاری (پروموشن) ← ۳) ذینفعان ← ۴) تقاضای نهایی؛ ماه جاری فقط روزهای باقی‌مانده پس از تاریخ موجودی
 *   ۵) تخصیص ماده کلیدی (ماده‌محور): اولویت حاشیه هر کیلو، ABC (و در هم‌کلاس‌ها حاشیه هر کیلو) یا تناسبی
 *   ۶) ظرفیت‌سنجی دو مرحله‌ای (اول تقاضا، بعد ذخیره اطمینان با ظرفیت باقی‌مانده)، زمان راه‌اندازی، تقویم کاری،
 *      بازنویسی دستی MPS و محدودیت همه مواد (کلیدی، درون‌گروهی، و مواد دیگر پیش از رسیدن سفارش جدید)
 *      ماده آزادشده به‌خاطر محدودیت ظرفیت دوباره تخصیص داده می‌شود (حداکثر ۳ دور)
 *   ۷) هم‌محصولی: خروجی جانبی = ورودی فرایند × سهم (جدول بازدهی) و موازنه جرم
 *   ۸) MRP: BOM مؤثر، دریافت قطعی همه مواد، طبقه‌بندی مواد پس از باز کردن کامل BOM، MOQ و مضرب سفارش، L+R
 *   ۹) جریان نقدینگی ۱۲ ماه (خرید با تورم بهای مواد)
 *
 * ذخیره اطمینان (یک تابع): SS = z × √((L+R)·σd² + d̄²·σL²)
 */
(function (IBP) {
  'use strict';

  var J = IBP.jalali, S = IBP.store, A = IBP.analytics, F = IBP.fmt;
  var cache = { key: null, value: null };
  var clsCache = { v: -1 };

  var ROLE_ORDER = ['مدیر فروش', 'مدیر بازاریابی', 'مدیر بازرگانی', 'مدیر کارخانه', 'مدیر مالی', 'مدیرعامل', 'هیئت‌مدیره'];
  var SL_DEFAULT = { AX: 0.98, AY: 0.97, AZ: 0.95, BX: 0.96, BY: 0.95, BZ: 0.92, CX: 0.93, CY: 0.9, CZ: 0.85 };
  var POLICIES = { margin: 'بیشترین حاشیه سود به ازای هر کیلو ماده کلیدی', abc: 'اولویت کلاس ABC و سپس حاشیه هر کیلو', proportional: 'تناسبی (همه محصولات به یک نسبت)' };
  var MODE_LABEL = { supply: 'ماده‌محور', demand: 'تقاضامحور' };

  function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] || 0; return s; }
  function zeros(n) { return new Array(n).fill(0); }
  function n(v, d) { v = Number(v); return isFinite(v) ? v : (d || 0); }
  function inRange(per, a, b) { return (!a || per >= a) && (!b || per <= b); }
  function wOf(p) { return (p.unitWeightKg || 0) / 1000; }
  function isoPeriod(iso) {
    if (!iso) return null;
    var x = String(iso).slice(0, 10).split('-').map(Number);
    if (x.length < 3 || !x[0]) return null;
    var j = J.toJalali(x[0], x[1], x[2]);
    return J.period(j.jy, j.jm);
  }

  /* ======================= تنظیمات و حالت شرکت ======================= */
  function openingBalances(st) {
    var rows = S.all('openingBalances'), by = {};
    rows.forEach(function (r) { by[r.item] = n(r.amount); });
    var pick = function (item, key) { return by[item] !== undefined ? by[item] : (st[key] !== undefined && st[key] !== null && st[key] !== '' ? n(st[key]) : null); };
    return { cash: pick('موجودی نقد', 'openingCash'), ar: pick('مطالبات از مشتریان', 'openingAR'), ap: pick('بدهی به تأمین‌کنندگان', 'openingAP'), minCash: pick('حداقل نقد مجاز', 'minCash') };
  }
  function settings() {
    var st = S.settings();
    var tplPlan = IBP.templates && IBP.templates.planOf ? IBP.templates.planOf(st.templateId || st.companyCode || '') : { mode: 'demand' };
    var ob = openingBalances(st);
    return {
      mode: st.planMode || tplPlan.mode || 'demand',
      months: 12,
      policy: st.allocPolicy || 'margin',
      icPriority: st.icPriority || 'group',
      reserveKeySS: st.reserveKeySS !== false,
      immediatePurchase: !!st.immediatePurchase,
      sl: Object.assign({}, SL_DEFAULT, st.slMatrix || {}),
      fgReviewDays: st.fgReviewDays !== undefined ? st.fgReviewDays : 7,
      prodLeadDays: st.productionLeadDays || 7,
      prodLeadStdDays: st.productionLeadStdDays !== undefined ? st.productionLeadStdDays : 2,
      errorCorrelation: st.errorCorrelation !== undefined ? n(st.errorCorrelation) : 0,
      openingCash: n(ob.cash), minCash: n(ob.minCash),
      openingMissing: ['cash', 'ar', 'ap'].filter(function (k) { return ob[k] === null; }),
      cashSalesShare: st.cashSalesShare !== undefined ? st.cashSalesShare : 0.2,
      creditDays: st.creditDays || null,
      openingAR: n(ob.ar), openingAP: n(ob.ap),
      dpoDays: st.dpoDays || 45,
      anchors: (tplPlan.anchors || [])
    };
  }

  /** مواد کلیدی شرکت: پرچم «ماده کلیدی» در داده پایه؛ اگر هیچ‌کدام علامت نخورده، از الگوی شرکت (نام) */
  function anchors(cfg) {
    var mats = S.all('materials');
    var keyed = mats.filter(function (m) { return m.isKey; });
    if (keyed.length || cfg.mode !== 'supply') return keyed;
    return mats.filter(function (m) { return !m.madeFromId && cfg.anchors.some(function (a) { return String(m.name || '').indexOf(a) === 0; }); });
  }

  /** مراحل چرخه به ترتیب حالت شرکت */
  function steps(mode) {
    var s = [
      { id: 'forecast', route: 'flow-forecast', title: 'پیش‌بینی تقاضا', icon: 'trend', sub: 'پیش‌بینی پایه با آزمون روی گذشته و انتخاب بهترین روش' },
      { id: 'demand', route: 'flow-demand', title: 'تقاضای نهایی', icon: 'target', sub: 'پروموشن، طرح فروش و نظر ذینفعان' },
      { id: 'capacity', route: 'flow-capacity', title: 'ظرفیت‌سنجی تولید', icon: 'factory', sub: 'آیا تقاضا قابل تولید است؟' },
      { id: 'mrp', route: 'flow-mrp', title: 'مواد و ذخیره اطمینان', icon: 'warehouse', sub: 'نیاز مواد، ذخیره اطمینان و برنامه خرید' },
      { id: 'cash', route: 'flow-cash', title: 'جریان نقدینگی', icon: 'coins', sub: 'منابع و مصارف ۱۲ ماه آینده' }
    ];
    if (mode === 'supply') s.unshift({ id: 'material', route: 'flow-material', title: 'ماده کلیدی و تناژ', icon: 'stack', sub: 'موجودی و برنامه ورود ماده کلیدی ← سقف تناژ قابل تولید' });
    return s.map(function (x, i) { x.no = i + 1; return x; });
  }

  /* ======================= کلاس و سطح خدمت ======================= */
  function classes(cfg) {
    var key = S.version + '|' + JSON.stringify(cfg.sl);
    if (clsCache.key === key) return clsCache.value;
    var out = new Map();
    var rows = [];
    try { rows = IBP.portfolio.compute({ months: 12 }).rows; } catch (e) { rows = []; }
    rows.forEach(function (r) { out.set(r.id, { abc: r.abc, xyz: r.xyz }); });
    S.all('products').forEach(function (p) {
      var c = out.get(p.id) || { abc: p.abc || 'C', xyz: p.xyz || 'Z' };
      if (!rows.length) c = { abc: p.abc || 'C', xyz: p.xyz || 'Z' };
      c.sl = cfg.sl[c.abc + c.xyz] || 0.95;
      c.z = IBP.supply.zOf(c.sl);
      out.set(p.id, c);
    });
    clsCache = { key: key, value: out };
    return out;
  }

  var safetyStock = IBP.pc.safetyStock;
  function relError(p, cycle) { return IBP.pc.relError(p, cycle); }

  /**
   * تابع ذخیره اطمینان محصول (یک تابع برای چرخه، صفحه تأمین، سناریو و موتور پایتون):
   * z از ماتریس ABC×XYZ، σd = خطای نسبی پیش‌بینی × تقاضا، L = زمان تولید + دوره بازبینی، سقف ماندگاری.
   * روش «روز ثابت» در تنظیمات: SS = روز ذخیره اطمینان محصول ÷ ۳۰ × تقاضا.
   */
  function makeSSFn(cfg, cls, cycle, info) {
    var PL = cfg.prodLeadDays / 30, R = cfg.fgReviewDays / 30, sL = cfg.prodLeadStdDays / 30;
    var days = S.settings().ssMethod === 'days';
    return function (p, d) {
      var c = cls.get(p.id) || { z: IBP.supply.zOf(0.95), sl: 0.95 };
      var rel = relError(p, cycle);
      var shelfM = p.shelfLifeDays ? p.shelfLifeDays / 30 : 99;
      var arr = d.map(function (v, t) {
        var m = d[t + 1] !== undefined ? (v + d[t + 1]) / 2 : v;
        var ss = days ? (p.safetyStockDays || 0) / 30 * m : safetyStock(c.z, m, rel * m, PL, sL, R);
        return Math.max(0, Math.min(ss, m * Math.max(0.1, shelfM * 0.4)));
      });
      var mu = sum(d) / Math.max(1, d.length);
      if (info) info[p.id] = { z: c.z, sl: c.sl, abc: c.abc, xyz: c.xyz, rel: rel, sd: rel * mu, d: mu, L: PL + R, sL: sL, ss: sum(arr) / Math.max(1, arr.length),
        days: mu > 0 ? sum(arr) / arr.length / mu * 30 : 0, method: days ? 'days' : 'statistical' };
      return arr;
    };
  }
  function ssFunction(info) {
    var cfg = settings();
    return makeSSFn(cfg, classes(cfg), A.ctx().cycle, info);
  }

  /* ======================= ۱ تا ۴: تقاضا ======================= */
  function matches(rec, p) {
    if (rec.productId) return rec.productId === p.id;
    if (rec.familyId) return rec.familyId === p.familyId;
    return true;
  }

  function demand(cfg, periods) {
    var T = periods.length, cycle = periods[0];
    var stat = A.forecastMap('آماری', cycle);
    var hasStat = stat.size > 0;
    var warnings = [];
    var lohi = {};
    S.all('forecasts').forEach(function (f) {
      if (f.version !== 'آماری' || f.cycle !== cycle) return;
      var r = lohi[f.productId] = lohi[f.productId] || {};
      r[f.period] = [f.lo, f.hi];
    });
    var products = S.all('products').filter(function (p) { return p.active !== false && p.lifecycle !== 'توقف'; });
    var icd = S.meta('icDemand'), icMap = icd && icd.byProduct ? icd.byProduct : {};
    var promos = S.all('promotions').filter(function (x) { return x.active !== false; });
    var inputs = S.all('demandInputs').filter(function (x) { return x.active !== false; })
      .slice().sort(function (a, b) { return ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role); });
    var roles = [];
    inputs.forEach(function (x) { if (roles.indexOf(x.role) < 0) roles.push(x.role); });
    var asOf = IBP.pc.asOfInfo(cycle);
    asOf.warnings.forEach(function (w) { warnings.push(w); });

    // پیش‌بینی پایه با چرخه عمر محصول
    var histMonths = {};
    var si = A.salesIndex();
    si.forEach(function (m, per) { if (per < cycle) m.forEach(function (v, pid) { if (v.qty > 0) histMonths[pid] = (histMonths[pid] || 0) + 1; }); });
    var baseOf = {};
    S.all('products').forEach(function (p) { var m = stat.get(p.id); baseOf[p.id] = periods.map(function (per) { return m ? (m.get(per) || 0) : 0; }); });
    var life = {};
    products.forEach(function (p) {
      var base = baseOf[p.id].slice(), note = [];
      var launch = isoPeriod(p.launchDate);
      var isNew = p.lifecycle === 'معرفی' || (launch && J.diff(launch, cycle) < 6);
      var like = p.likeProductId ? S.get('products', p.likeProductId) : null;
      if (like && ((histMonths[p.id] || 0) < 6 || sum(base) <= 0)) {
        var ramp = Math.max(0, n(p.rampMonths, 3)), ratio = p.likeRatio !== undefined && p.likeRatio !== null && p.likeRatio !== '' ? n(p.likeRatio, 1) : 1;
        base = periods.map(function (per, t) {
          var age = launch ? J.diff(launch, per) : t;
          var f = ramp > 0 ? Math.min(1, Math.max(0, (age + 1) / ramp)) : 1;
          return (baseOf[like.id][t] || 0) * ratio * f;
        });
        note.push('از محصول مشابه ' + like.name);
      } else if (isNew && (histMonths[p.id] || 0) < 6) {
        warnings.push({ level: 'warning', productId: p.id, text: 'محصول جدید «' + p.name + '» سابقه فروش کافی ندارد و محصول مشابه برایش تعیین نشده؛ پیش‌بینی آن قابل اتکا نیست' });
      }
      if (launch && launch > cycle) base = base.map(function (v, t) { return periods[t] < launch ? 0 : v; });
      life[p.id] = { base: base, note: note };
    });
    // توقف برنامه‌ریزی‌شده: تقاضای پس از توقف به محصول جایگزین منتقل می‌شود
    products.forEach(function (p) {
      var po = isoPeriod(p.phaseOutDate);
      if (!po) return;
      var L = life[p.id], succ = p.successorId && life[p.successorId] ? p.successorId : null;
      L.base = L.base.map(function (v, t) {
        if (periods[t] <= po) return v;
        if (succ) life[succ].base[t] += v;
        return 0;
      });
      L.note.push('توقف از ' + J.label(J.addMonths(po, 1)) + (succ ? '؛ انتقال به ' + S.name('products', succ) : ''));
      if (!succ && po < periods[T - 1]) warnings.push({ level: 'info', productId: p.id, text: 'تقاضای «' + p.name + '» پس از تاریخ توقف حذف شد (محصول جایگزین تعیین نشده)' });
    });

    var rows = products.map(function (p) {
      var base = life[p.id].base;
      var lh = lohi[p.id] || {};
      var promoMult = periods.map(function (per) {
        var f = 1;
        promos.forEach(function (x) { if (matches(x, p) && inRange(per, x.startPeriod, x.endPeriod)) f *= Math.max(0, 1 + n(x.uplift)); });
        return f;
      });
      var priceMult = periods.map(function (per) {
        var f = 1;
        promos.forEach(function (x) { if (matches(x, p) && inRange(per, x.startPeriod, x.endPeriod)) f *= Math.max(0, 1 + n(x.priceEffect)); });
        return f;
      });
      var afterPromo0 = base.map(function (v, t) { return v * promoMult[t]; });
      var icRow = icMap[p.id];
      var afterPromo = afterPromo0.map(function (v, t) { return icRow && icRow[periods[t]] !== undefined && icRow[periods[t]] !== null ? icRow[periods[t]] : v; });
      return {
        ic: afterPromo.map(function (v, t) { return v - afterPromo0[t]; }), icSource: icRow ? true : false, lifeNote: life[p.id].note,
        product: p, base: base, lo: periods.map(function (per) { return (lh[per] || [])[0]; }), hi: periods.map(function (per) { return (lh[per] || [])[1]; }),
        promo: afterPromo0.map(function (v, t) { return v - base[t]; }), priceMult: priceMult,
        cur: afterPromo.slice(), byRole: {}
      };
    });

    inputs.forEach(function (x) {
      // نیاز اعلام‌شده شرکت‌های گروه قطعی است: نظر کلی (خانواده/شرکت) روی آن اعمال نمی‌شود، فقط نظر مخصوص همان کالا
      var scope = rows.filter(function (r) { return matches(x, r.product) && (!r.icSource || x.productId === r.product.id); });
      if (!scope.length) return;
      periods.forEach(function (per, t) {
        if (!inRange(per, x.startPeriod, x.endPeriod)) return;
        if (x.method === 'مقدار ماهانه (جایگزین)') {
          var tot = sum(scope.map(function (r) { return r.cur[t]; }));
          scope.forEach(function (r) {
            var nv = tot > 0 ? n(x.value) * r.cur[t] / tot : n(x.value) / scope.length;
            var d = Math.max(0, nv) - r.cur[t];
            (r.byRole[x.role] = r.byRole[x.role] || zeros(T))[t] += d;
            r.cur[t] += d;
          });
        } else {
          scope.forEach(function (r) {
            var d = r.cur[t] * n(x.value);
            if (r.cur[t] + d < 0) d = -r.cur[t];
            (r.byRole[x.role] = r.byRole[x.role] || zeros(T))[t] += d;
            r.cur[t] += d;
          });
        }
      });
    });
    rows.forEach(function (r) {
      r.final = r.cur.map(function (v) { return Math.max(0, Math.round(v)); });
      // ماه جاری: فقط روزهای باقی‌مانده پس از تاریخ موجودی برنامه‌ریزی می‌شود
      r.plan = r.final.slice();
      r.plan[0] = Math.round(r.final[0] * asOf.fraction);
      r.stake = periods.map(function (_, t) { return r.final[t] - r.base[t] - r.promo[t] - r.ic[t]; });
      var w = wOf(r.product);
      r.tons = { base: sum(r.base) * w, promo: sum(r.promo) * w, ic: sum(r.ic) * w, stake: sum(r.stake) * w, final: sum(r.final) * w, plan: sum(r.plan) * w };
      delete r.cur;
    });
    var tons = function (key) { return sum(rows.map(function (r) { return r.tons[key]; })); };
    var roleTons = {};
    roles.forEach(function (role) { roleTons[role] = sum(rows.map(function (r) { return r.byRole[role] ? sum(r.byRole[role]) * wOf(r.product) : 0; })); });
    return {
      hasStat: hasStat, rows: rows, roles: roles, roleTons: roleTons, asOf: asOf, warnings: warnings,
      totals: { base: tons('base'), promo: tons('promo'), ic: tons('ic'), stake: tons('stake'), final: tons('final'), plan: tons('plan') },
      icDemand: icd || null,
      monthlyTons: periods.map(function (_, t) { return sum(rows.map(function (r) { return r.final[t] * wOf(r.product); })); }),
      promos: promos, inputs: inputs
    };
  }

  /* ======================= ۵: ماده کلیدی و تخصیص ======================= */
  /** مصرف ماده کلیدی برای یک واحد هر محصول (BOM مؤثر، مواد نیمه‌ساخته و ضایعات) */
  function keyCoefficients(keys) {
    var all = IBP.pc.baseCoefficients(), ids = {};
    keys.forEach(function (k) { ids[k.id || (k.material && k.material.id)] = true; });
    var coef = {};
    Object.keys(all).forEach(function (pid) {
      Object.keys(all[pid]).forEach(function (mid) { if (ids[mid]) (coef[pid] = coef[pid] || {})[mid] = all[pid][mid]; });
    });
    return coef;
  }

  /** ترتیب اولویت محصولات (همان ترتیب برای تخصیص ماده و برنامه تولید) */
  function priorityOrder(cfg, rows, cls, coef) {
    var order = rows.slice(), rk = { A: 0, B: 1, C: 2 };
    order.forEach(function (r) {
      var p = r.product, c = coef[p.id] || {}, kg = 0;
      Object.keys(c).forEach(function (k) { kg += c[k]; });
      var margin = (p.unitPrice || 0) - (p.unitCost || 0);
      // حاشیه هر کیلو ماده کلیدی؛ بدون ماده کلیدی: حاشیه هر کیلو وزن محصول
      r.priorityScore = kg > 0 ? margin / kg : (p.unitWeightKg > 0 ? margin / p.unitWeightKg : margin);
      r.icFirst = cfg.icPriority === 'group' && r.icSource ? 0 : 1;
    });
    var cmpScore = function (a, b) { return b.priorityScore - a.priorityScore; };
    if (cfg.policy === 'abc') {
      var rank = function (r) { var x = (cls.get(r.product.id) || {}).abc; return x in rk ? rk[x] : 2; };
      order.sort(function (a, b) { return (a.icFirst - b.icFirst) || (rank(a) - rank(b)) || cmpScore(a, b); });
    } else if (cfg.policy === 'margin') {
      order.sort(function (a, b) { return (a.icFirst - b.icFirst) || cmpScore(a, b); });
    } else {
      order.sort(function (a, b) { return (a.icFirst - b.icFirst) || cmpScore(a, b); });
    }
    return order;
  }

  /** موجودی و برنامه ورود هر ماده کلیدی (یک منبع: ردیف‌های برنامه ورود؛ سفارش در راه فقط بدون ردیف سفارش) */
  function keyStocks(keys, periods) {
    var T = periods.length, lines = IBP.pc.supplyLines(periods), stock = IBP.pc.materialStock();
    var onHand = {};
    S.all('materialInventory').forEach(function (x) { onHand[x.materialId] = (onHand[x.materialId] || 0) + (x.qty || 0); });
    return keys.map(function (k) {
      var l = lines[k.id] || { firm: zeros(T), planned: zeros(T), price: new Array(T).fill(null), onOrder: 0, onOrderAt: -1 };
      var arrivals = periods.map(function (_, t) { return l.firm[t] + l.planned[t]; });
      var onOrderArr = zeros(T);
      if (l.onOrder > 0 && l.onOrderAt >= 0) onOrderArr[l.onOrderAt] = l.onOrder;
      return {
        material: k, opening: stock[k.id] || 0, onHandRaw: onHand[k.id] || 0, semi: (stock[k.id] || 0) - (onHand[k.id] || 0),
        onOrder: l.onOrder || 0, onOrderArr: onOrderArr, ignoredOnOrder: l.ignoredOnOrder || 0,
        arrivals: arrivals, firm: l.firm.slice(), price: periods.map(function (_, t) { return IBP.pc.materialPrice(k, t, l.price[t]); })
      };
    });
  }

  function envelope(cfg, periods, dem, cls, limits) {
    var T = periods.length, keys = anchors(cfg);
    var res = { keys: keys, mode: cfg.mode, active: cfg.mode === 'supply' && keys.length > 0 };
    var rows = dem.rows;
    var inv = A.inventoryByProduct();
    var coef = keyCoefficients(keys);
    // نیاز تولید: تقاضای برنامه (پس از تاریخ موجودی) منهای موجودی کالای ساخته‌شده
    rows.forEach(function (r) {
      var stock = inv.get(r.product.id) || 0;
      r.fgUse = zeros(T); r.prodNeed = zeros(T); r.prodNeed0 = zeros(T);
      r.plan.forEach(function (d, t) { var u = Math.min(stock, d); stock -= u; r.fgUse[t] = u; r.prodNeed0[t] = d - u; r.prodNeed[t] = d - u; });
      var lim = limits && limits[r.product.id];
      if (lim) r.prodNeed = r.prodNeed.map(function (q, t) { return Math.min(q, lim[t]); });
    });
    var order = priorityOrder(cfg, rows, cls, coef);
    res.order = order.map(function (r) { return r.product.id; });
    if (!res.active) {
      rows.forEach(function (r) { r.approved = r.plan.slice(); r.alloc = r.prodNeed0.slice(); r.cut = zeros(T); r.keyCoef = coef[r.product.id] || {}; });
      return res;
    }
    var K = keyStocks(keys, periods);
    K.forEach(function (k) {
      k.req = periods.map(function (_, t) { return sum(rows.map(function (r) { return r.prodNeed0[t] * ((coef[r.product.id] || {})[k.material.id] || 0); })); });
      k.used = zeros(T); k.allocDemand = zeros(T); k.avail = zeros(T); k.usable = zeros(T); k.closing = zeros(T); k.short = zeros(T);
    });
    // ذخیره اطمینان ماده کلیدی (همان تابع؛ سطح خدمت از کلاس XYZ نیاز ماده، دوره بازبینی ماده)
    K.forEach(function (k) {
      var d = sum(k.req) / T;
      var sds = rows.map(function (r) {
        var c = (coef[r.product.id] || {})[k.material.id] || 0;
        if (!c) return 0;
        return c * relError(r.product, periods[0]) * sum(r.prodNeed0) / T;
      });
      var ind = sum(sds.map(function (x) { return x * x; })), tot = sum(sds);
      var sd = Math.sqrt(Math.max(0, (1 - cfg.errorCorrelation) * ind + cfg.errorCorrelation * tot * tot));
      var ld = IBP.pc.leadDays(k.material);
      var L = ld.L / 30, sL = ld.sL / 30, R = IBP.pc.reviewDays(k.material) / 30;
      var mu = d, cv = mu > 0 ? Math.sqrt(k.req.reduce(function (a, v) { return a + (v - mu) * (v - mu); }, 0) / T) / mu : 1;
      var xyz = cv <= 0.2 ? 'X' : cv <= 0.5 ? 'Y' : 'Z';
      var sl = cfg.sl['A' + xyz] || 0.95;
      k.serviceLevel = sl; k.abc = 'A'; k.xyz = xyz;
      k.ss = cfg.reserveKeySS ? safetyStock(IBP.supply.zOf(sl), d, sd, L, sL, R) : 0;
      k.sd = sd; k.L = L; k.sL = sL; k.R = R;
    });
    rows.forEach(function (r) { r.alloc = zeros(T); });
    var carry = {};
    K.forEach(function (k) { carry[k.material.id] = k.opening; });
    for (var t = 0; t < T; t++) {
      var left = {};
      K.forEach(function (k) {
        var id = k.material.id;
        k.avail[t] = carry[id] + k.arrivals[t] + k.onOrderArr[t];
        k.usable[t] = Math.max(0, k.avail[t] - k.ss);
        left[id] = k.usable[t];
      });
      if (cfg.policy === 'proportional') {
        var fill = {};
        K.forEach(function (k) {
          var need = sum(rows.map(function (r) { return r.prodNeed[t] * ((coef[r.product.id] || {})[k.material.id] || 0); }));
          fill[k.material.id] = need > 0 ? Math.min(1, left[k.material.id] / need) : 1;
        });
        rows.forEach(function (r) {
          var c = coef[r.product.id] || {}, f = 1;
          Object.keys(c).forEach(function (kid) { if (fill[kid] !== undefined && c[kid] > 0) f = Math.min(f, fill[kid]); });
          r.alloc[t] = Math.floor(r.prodNeed[t] * f);
        });
      } else {
        order.forEach(function (r) {
          var c = coef[r.product.id] || {}, cap = r.prodNeed[t];
          Object.keys(c).forEach(function (kid) { if (left[kid] !== undefined && c[kid] > 0) cap = Math.min(cap, left[kid] / c[kid]); });
          var q = Math.max(0, Math.floor(cap + 1e-9));
          r.alloc[t] = q;
          Object.keys(c).forEach(function (kid) { if (left[kid] !== undefined) left[kid] -= q * c[kid]; });
        });
      }
      K.forEach(function (k) {
        var id = k.material.id;
        k.allocDemand[t] = sum(rows.map(function (r) { return r.alloc[t] * ((coef[r.product.id] || {})[id] || 0); }));
        k.used[t] = k.allocDemand[t];
        k.short[t] = Math.max(0, k.req[t] - k.used[t]);
        k.closing[t] = k.avail[t] - k.used[t];
        carry[id] = k.closing[t];
      });
    }
    rows.forEach(function (r) {
      r.approved = r.plan.map(function (d, t) { return Math.round(r.fgUse[t] + r.alloc[t]); });
      r.cut = r.plan.map(function (d, t) { return d - r.approved[t]; });
      r.keyCoef = coef[r.product.id] || {};
    });
    K.forEach(function (k) {
      var id = k.material.id, tonsDemand = 0, kgUse = 0;
      rows.forEach(function (r) {
        var c = r.keyCoef[id] || 0; if (!c) return;
        tonsDemand += sum(r.prodNeed0) * wOf(r.product); kgUse += sum(r.prodNeed0) * c;
      });
      k.kgPerTon = tonsDemand > 0 ? kgUse / tonsDemand : null;
      k.totalUsable = k.opening + k.onOrder + sum(k.arrivals) - k.ss;
      k.potentialTons = k.kgPerTon ? Math.max(0, k.totalUsable) / k.kgPerTon : null;
      k.demandTons = tonsDemand;
      k.coverage = sum(k.req) > 0 ? Math.max(0, k.totalUsable) / sum(k.req) : null;
      k.surplus = Math.max(0, k.closing[T - 1] - k.ss);
    });
    res.keys = K;
    res.coef = coef;
    res.cutTons = sum(rows.map(function (r) { return sum(r.cut) * wOf(r.product); }));
    return res;
  }

  /* ======================= محدودیت مواد در برنامه تولید ======================= */
  /**
   * موجودی تجمعی هر ماده خریدنی در هر ماه؛ تولید هر ماه از آن بیشتر نمی‌شود.
   *   ماده کلیدی (ماده‌محور) و ماده درون‌گروهی با برنامه ورود: موجودی + همه ردیف‌های برنامه ورود (منهای ذخیره ماده کلیدی)
   *   مواد دیگر: موجودی + سفارش‌های قطعی تا رسیدن زودترین سفارش جدید (ماه جاری + زمان تأمین)؛ بعد از آن بدون محدودیت
   *   حالت «خرید فوری» (تنظیمات): مواد دیگر بدون محدودیت
   */
  function materialGate(cfg, periods, env) {
    var T = periods.length, coef = IBP.pc.baseCoefficients(), stock = IBP.pc.materialStock(), lines = IBP.pc.supplyLines(periods);
    var keyIds = {}, keySS = {};
    if (env && env.active) env.keys.forEach(function (k) { keyIds[k.material.id] = true; keySS[k.material.id] = k.ss || 0; });
    var mats = {}, warn = [];
    Object.keys(coef).forEach(function (pid) { Object.keys(coef[pid]).forEach(function (mid) { mats[mid] = true; }); });
    var cum = {}, use = {}, info = {};
    Object.keys(mats).forEach(function (mid) {
      var m = S.get('materials', mid); if (!m) return;
      var l = lines[mid] || { firm: zeros(T), planned: zeros(T), onOrder: 0, onOrderAt: -1 };
      var key = !!keyIds[mid];
      var ic = !!m.internalCompany && (sum(l.firm) + sum(l.planned)) > 0;
      var lt = IBP.pc.ltMonths(IBP.pc.leadDays(m).L);
      var rec = periods.map(function (_, t) { return l.firm[t] + (key || ic ? l.planned[t] : 0) + (t === l.onOrderAt ? l.onOrder : 0); });
      var c = [], acc = (stock[mid] || 0) - (key && cfg.reserveKeySS ? keySS[mid] : 0);
      for (var t = 0; t < T; t++) {
        acc += rec[t];
        var open = !key && !ic && (cfg.immediatePurchase || t >= lt);
        c.push(open ? Infinity : acc);
      }
      if (m.internalCompany && !ic && !key) warn.push({ level: 'info', text: 'برنامه تأمین «' + m.name + '» از ' + IBP.templates.companyName(String(m.internalCompany).toUpperCase()) + ' دریافت نشده؛ فقط با زمان تأمین محدود شد' });
      cum[mid] = c; use[mid] = zeros(T); info[mid] = { material: m, key: key, ic: ic, lt: lt };
    });
    var limits = {};
    function slack(mid, t) {
      var c = cum[mid], u = use[mid], s = Infinity, cu = 0;
      for (var i = 0; i < T; i++) { cu += u[i]; if (i >= t && c[i] !== Infinity) s = Math.min(s, c[i] - cu); }
      return s;
    }
    return {
      max: function (pid, t, want) {
        var cf = coef[pid]; if (!cf) return want;
        var lim = want, by = null;
        Object.keys(cf).forEach(function (mid) {
          if (!cum[mid] || !(cf[mid] > 0)) return;
          var s = slack(mid, t);
          if (s === Infinity) return;
          var q = Math.max(0, s) / cf[mid];
          if (q < lim) { lim = q; by = mid; }
        });
        if (by && lim < want - 1e-6) {
          var k = pid + '|' + t, cur = limits[k];
          if (!cur || cur.short < want - lim) limits[k] = { productId: pid, t: t, materialId: by, short: want - lim };
        }
        return lim;
      },
      use: function (pid, t, q) {
        var cf = coef[pid]; if (!cf) return;
        Object.keys(cf).forEach(function (mid) { if (use[mid]) use[mid][t] += q * cf[mid]; });
      },
      report: function () {
        var list = Object.keys(limits).map(function (k) { return limits[k]; });
        var byMaterial = {};
        list.forEach(function (x) {
          var b = byMaterial[x.materialId] = byMaterial[x.materialId] || { material: info[x.materialId].material, key: info[x.materialId].key, ic: info[x.materialId].ic, leadMonths: info[x.materialId].lt, products: {}, months: [], shortUnits: 0 };
          b.products[x.productId] = (b.products[x.productId] || 0) + x.short;
          if (b.months.indexOf(x.t) < 0) b.months.push(x.t);
          b.shortUnits += x.short;
        });
        return { limits: list, byMaterial: byMaterial, materials: Object.keys(byMaterial).map(function (k) { return byMaterial[k]; }), warnings: warn, immediatePurchase: cfg.immediatePurchase };
      }
    };
  }

  /* ======================= ۶: ظرفیت ======================= */
  function capacity(cfg, periods, dem, cls, env) {
    var T = periods.length, cycle = periods[0];
    var map = new Map();
    dem.rows.forEach(function (r) { map.set(r.product.id, r.approved); });
    var ssInfo = {};
    var ssFn = makeSSFn(cfg, cls, cycle, ssInfo);
    var gate = materialGate(cfg, periods, env);
    var inp = IBP.supply.inputs({ months: T, demandMap: map, ssFn: ssFn, order: env.order, gate: gate, overrides: S.meta('mpsOverrides') || {} });
    var run = IBP.supply.savedRun(inp), plan;
    if (run) {
      plan = IBP.supply.project(inp, run.alloc.map(function (a) { return { pid: a.productId, rid: a.resourceId, t: a.t, qty: a.qty, kind: a.kind, setup: a.setup || 0 }; }), 'python');
      plan.solver = { status: run.status, objective: run.objective, at: run.at };
      plan.materialGate = gate.report();
    } else plan = IBP.supply.planLocal(inp);
    var rowsBy = {};
    plan.rows.forEach(function (r) { rowsBy[r.product.id] = r; });
    dem.rows.forEach(function (r) { var pr = rowsBy[r.product.id]; if (pr) pr.priceMult = r.priceMult; });
    // RCCP: ساعت لازم برای کل تقاضای تأییدشده روی خط اصلی (بدون محدودیت، با زمان راه‌اندازی)
    var primary = {};
    inp.items.forEach(function (it) { if (it.routes[0]) primary[it.product.id] = it.routes[0]; });
    var req = {};
    dem.rows.forEach(function (r) {
      var rt = primary[r.product.id]; if (!rt) return;
      var a = req[rt.resourceId] = req[rt.resourceId] || zeros(T);
      r.approved.forEach(function (q, t) { if (q > 0) a[t] += q / rt.unitsPerHour + (rt.setupHours || 0); });
    });
    plan.resources.forEach(function (x) {
      x.required = req[x.resource.id] || zeros(T);
      x.rccp = x.required.map(function (h, t) { return x.capT[t] ? h / x.capT[t] : null; });
    });
    dem.rows.forEach(function (r) {
      var pr = rowsBy[r.product.id];
      r.capShort = pr ? pr.shortage.slice() : zeros(T);
      r.feasible = r.approved.map(function (q, t) { return Math.max(0, q - r.capShort[t]); });
      r.ss = pr ? pr.ss : zeros(T);
      r.ssInfo = ssInfo[r.product.id] || null;
    });
    var mg = plan.materialGate || { limits: [], materials: [] };
    var limBy = {};
    mg.limits.forEach(function (x) { limBy[x.productId + '|' + x.t] = x; });
    var gaps = [];
    plan.rows.forEach(function (r) {
      r.shortage.forEach(function (q, t) {
        if (q > 0.5) {
          var lm = limBy[r.product.id + '|' + t];
          gaps.push({ product: r.product, t: t, period: periods[t], qty: q, tons: q * wOf(r.product), value: q * (r.product.unitPrice || 0),
            resource: primary[r.product.id] ? S.get('resources', primary[r.product.id].resourceId) : null,
            material: lm ? S.get('materials', lm.materialId) : null, cause: lm ? 'material' : 'capacity' });
        }
      });
    });
    gaps.sort(function (a, b) { return b.value - a.value; });
    return {
      plan: plan, inputs: inp, gaps: gaps, ssInfo: ssInfo, materialGate: mg,
      bottlenecks: mg.materials.length ? mg.materials : null,
      feasibleTons: sum(dem.rows.map(function (r) { return sum(r.feasible) * wOf(r.product); }))
    };
  }

  /* ======================= ۷: MRP ======================= */
  /**
   * MRP مشترک (چرخه، صفحه تأمین و سناریوها)
   *   نیاز ناخالص از BOM مؤثر (جدول بازدهی + BOM)؛ مواد نیمه‌ساخته اول باز می‌شوند و بعد طبقه‌بندی ABC/XYZ انجام می‌شود
   *   دریافت قطعی: ردیف‌های «سفارش‌شده/قطعی» همه مواد + سفارش در راه (فقط بدون ردیف سفارش)؛ ماده کلیدی: کل برنامه ورود
   *   سفارش جدید: حداقل MOQ و گرد به مضرب سفارش؛ زودتر از زمان تأمین نمی‌رسد (مگر در حالت خرید فوری)
   *   ذخیره اطمینان ماده: z × √((L+R)·σ² + d̄²·σL²) با همبستگی خطای پیش‌بینی محصولات
   */
  function mrpCore(cfg, periods, plan, keyIds, ssInfo) {
    var T = periods.length, bom = IBP.pc.bom(periods[0]);
    keyIds = keyIds || [];
    var gross = {}, users = {};
    var prodBy = {};
    plan.rows.forEach(function (r) { prodBy[r.product.id] = r.production; });
    bom.forEach(function (b) {
      var pr = prodBy[b.productId]; if (!pr) return;
      var g = gross[b.materialId] = gross[b.materialId] || zeros(T);
      for (var t = 0; t < T; t++) {
        var q = pr[t] * (b.qtyPer || 0) * (1 + (b.scrap || 0));
        g[t] += q;
        if (q > 0) { var u = users[b.materialId] = users[b.materialId] || {}; u[b.productId] = (u[b.productId] || 0) + q; }
      }
    });
    // انحراف معیار نیاز هر ماده: Σ(c·σ)² با همبستگی ρ: (۱−ρ)Σ(cσ)² + ρ(Σcσ)²
    var sqOf = {}, linOf = {};
    bom.forEach(function (b) {
      var si = ssInfo && ssInfo[b.productId]; if (!si) return;
      var c = (b.qtyPer || 0) * (1 + (b.scrap || 0)) * si.sd;
      sqOf[b.materialId] = (sqOf[b.materialId] || 0) + c * c;
      linOf[b.materialId] = (linOf[b.materialId] || 0) + c;
    });
    var rho = cfg.errorCorrelation || 0;
    var sdOf = function (mid) { return Math.sqrt(Math.max(0, (1 - rho) * (sqOf[mid] || 0) + rho * Math.pow(linOf[mid] || 0, 2))); };
    var onHand = {};
    S.all('materialInventory').forEach(function (r) { onHand[r.materialId] = (onHand[r.materialId] || 0) + (r.qty || 0); });
    var lines = IBP.pc.supplyLines(periods);
    var mats = S.all('materials');
    var matById = {};
    mats.forEach(function (m) { matById[m.id] = m; });
    var depth = function (m) { var d = 0, x = m; while (x && x.madeFromId && d < 6) { d++; x = matById[x.madeFromId]; } return d; };
    var ordered = mats.slice().sort(function (a, b) { return depth(b) - depth(a); });
    // گام ۱: باز کردن مواد نیمه‌ساخته (بدون ذخیره اطمینان) تا نیاز کامل ماده مبنا معلوم شود
    var semiRec = {};
    ordered.forEach(function (m) {
      if (!m.madeFromId) return;
      var g = gross[m.id]; if (!g) return;
      var inv = onHand[m.id] || 0, rec = zeros(T);
      for (var t = 0; t < T; t++) { var a = inv - g[t]; if (a < 0) { rec[t] = -a; a = 0; } inv = a; }
      semiRec[m.id] = rec;
      var bg = gross[m.madeFromId] = gross[m.madeFromId] || zeros(T);
      rec.forEach(function (q, t) { bg[t] += q * (m.madeFromRatio || 1); });
      var c = m.madeFromRatio || 1;
      sqOf[m.madeFromId] = (sqOf[m.madeFromId] || 0) + (sqOf[m.id] || 0) * c * c;
      linOf[m.madeFromId] = (linOf[m.madeFromId] || 0) + (linOf[m.id] || 0) * c;
      var u = users[m.madeFromId] = users[m.madeFromId] || {};
      u['semi:' + m.id] = sum(rec) * c;
    });
    // گام ۲: طبقه‌بندی مواد بعد از باز کردن کامل BOM (ارزش مصرف و نوسان نیاز)
    var value = {};
    mats.forEach(function (m) { value[m.id] = m.madeFromId ? 0 : sum(gross[m.id] || []) * (m.unitCost || 0); });
    var totalV = sum(mats.map(function (m) { return value[m.id]; })) || 1;
    var sortedV = mats.slice().sort(function (a, b) { return value[b.id] - value[a.id]; }), cumV = 0, mcls = {};
    sortedV.forEach(function (m) {
      var before = cumV / totalV; cumV += value[m.id];
      var abc = before < 0.8 ? 'A' : before < 0.95 ? 'B' : 'C';
      var g = gross[m.id] || zeros(T), mu = sum(g) / T, sd = Math.sqrt(g.reduce(function (a, v) { return a + (v - mu) * (v - mu); }, 0) / T);
      var cv = mu > 0 ? sd / mu : 1;
      var xyz = cv <= 0.2 ? 'X' : cv <= 0.5 ? 'Y' : 'Z';
      mcls[m.id] = { abc: abc, xyz: xyz, sl: cfg.sl[abc + xyz] || 0.95 };
    });
    var daysMethod = S.settings().ssMethod === 'days';
    var rows = [];
    ordered.forEach(function (m) {
      var g = gross[m.id];
      if (!g && keyIds.indexOf(m.id) < 0) return;
      g = g || zeros(T);
      var semi = !!m.madeFromId;
      var sup = S.get('suppliers', m.supplierId);
      var key = keyIds.indexOf(m.id) >= 0;
      var ld = IBP.pc.leadDays(m);
      var L = semi ? 0 : ld.L / 30, sL = semi ? 0 : ld.sL / 30, R = semi ? 0 : IBP.pc.reviewDays(m) / 30;
      var mu = sum(g) / T, sd = sdOf(m.id);
      var c = mcls[m.id] || { abc: 'C', xyz: 'Z', sl: 0.95 };
      var z = IBP.supply.zOf(c.sl);
      var ss = semi ? 0 : (daysMethod ? (m.safetyStockDays || 0) / 30 * mu : safetyStock(z, mu, sd, L, sL, R));
      var lt = semi ? 0 : IBP.pc.ltMonths(ld.L);
      var moq = semi ? 0 : n(m.moq), mult = semi ? 0 : n(m.orderMultiple);
      var l = lines[m.id] || { firm: zeros(T), planned: zeros(T), price: new Array(T).fill(null), onOrder: 0, onOrderAt: -1 };
      var firm = periods.map(function (_, t) { return (semi ? 0 : l.firm[t] + (key ? l.planned[t] : 0)) + (t === l.onOrderAt ? l.onOrder : 0); });
      var inv = onHand[m.id] || 0;
      var net = zeros(T), planned = zeros(T), releases = zeros(T), proj = [], late = [], shortQty = zeros(T), shortCum = zeros(T), belowSS = [];
      var deficit = 0;
      for (var t = 0; t < T; t++) {
        var avail = inv + firm[t] - g[t];
        if (semi) {
          planned[t] = semiRec[m.id] ? semiRec[m.id][t] : Math.max(0, -avail);
          avail += planned[t];
        } else if (key) {
          var d0 = Math.max(0, -avail);
          shortQty[t] = Math.max(0, d0 - deficit);   // کسری جدید همین ماه (نه تجمعی)
          shortCum[t] = d0; deficit = d0;
        } else if (avail < ss) {
          var need = ss - avail;
          if (t < lt && !cfg.immediatePurchase) {
            // سفارش جدید پیش از زمان تأمین نمی‌رسد؛ کسری تا رسیدن سفارش نمایش داده می‌شود
            if (avail < 0) { shortQty[t] = Math.max(0, -avail - deficit); deficit = -avail; }
            belowSS.push(t);
          } else {
            net[t] = need;
            var qty = IBP.pc.orderQty(need, moq, mult);
            planned[t] = qty;
            var rel = t - lt;
            if (rel < 0) { late.push(t); rel = 0; }
            releases[rel] += qty;
            avail += qty;
            deficit = 0;
          }
        }
        shortCum[t] = Math.max(shortCum[t], Math.max(0, -avail));
        inv = avail;
        proj.push(inv);
      }
      if (key) firm.forEach(function (q, t) { if (q > 0 && t - lt >= 0) releases[t - lt] += q; });
      var receipts = periods.map(function (_, t) { return firm[t] + planned[t]; });
      var priceAt = function (t) { return IBP.pc.materialPrice(m, t, l.price[t]); };
      var price = periods.map(function (_, t) { return priceAt(t); });
      var pv = receipts.map(function (q, t) { return semi ? 0 : q * price[t]; });
      rows.push({
        material: m, supplier: sup, key: key, semi: semi, abc: c.abc, xyz: c.xyz, sl: c.sl, z: z,
        gross: g, net: net, receipts: receipts, firm: firm, planned: planned, releases: releases, scheduled: firm, projected: proj, ss: ss, sd: sd, d: mu, L: L, sL: sL, R: R,
        rop: mu * (L + R) + ss, ssDays: mu > 0 ? ss / mu * 30 : 0, moq: moq, orderMultiple: mult,
        onHand: onHand[m.id] || 0, onOrder: l.onOrder || 0, ignoredOnOrder: l.ignoredOnOrder || 0, leadMonths: lt, late: late, belowSS: belowSS,
        short: shortQty, shortCum: shortCum, users: users[m.id] || {},
        purchaseValue: pv, price: price, value: sum(pv), internal: m.internalCompany || ''
      });
    });
    rows.sort(function (a, b) { return (b.key - a.key) || (sum(b.purchaseValue) - sum(a.purchaseValue)); });
    var ic = {};
    rows.forEach(function (r) {
      if (!r.internal || r.semi) return;
      var code = String(r.internal).toUpperCase();
      var x = ic[code] = ic[code] || { company: code, items: [], tons: zeros(T), value: 0 };
      x.items.push(r);
      r.receipts.forEach(function (q, t) { x.tons[t] += (r.material.uom === 'کیلوگرم' ? q / 1000 : r.material.uom === 'تن' ? q : 0); });
      x.value += r.value;
    });
    return {
      cycle: periods[0], periods: periods, rows: rows, ic: ic,
      purchaseValue: periods.map(function (_, t) { return sum(rows.map(function (r) { return r.purchaseValue[t]; })); }),
      lateCount: rows.filter(function (r) { return r.late.length; }).length,
      shortKeys: rows.filter(function (r) { return r.key && sum(r.short) > 0; }).length
    };
  }
  function mrp(cfg, periods, cap, env) {
    var keyIds = env.active ? env.keys.map(function (k) { return k.material.id; }) : [];
    return mrpCore(cfg, periods, cap.plan, keyIds, cap.ssInfo);
  }
  /** MRP برای یک برنامه دلخواه (سناریو) با همان قواعد چرخه */
  function mrpFor(plan) {
    var cfg = settings(), info = {};
    var fn = makeSSFn(cfg, classes(cfg), plan.cycle, info);
    plan.rows.forEach(function (r) { fn(r.product, r.demand); });
    var keyIds = cfg.mode === 'supply' ? anchors(cfg).map(function (k) { return k.id; }) : [];
    return mrpCore(cfg, plan.periods, plan, keyIds, info);
  }

  /* ======================= ۸: جریان نقدینگی ======================= */
  function shiftInto(arr, t, amount, months) {
    var lo = Math.floor(months), f = months - lo;
    if (t + lo < arr.length) arr[t + lo] += amount * (1 - f);
    if (f > 0 && t + lo + 1 < arr.length) arr[t + lo + 1] += amount * f;
  }
  function creditDays() {
    var cust = {};
    S.all('customers').forEach(function (c) { cust[c.id] = c; });
    var ctx = A.ctx(), win = J.range(J.addMonths(ctx.cycle, -12), 12), set = new Set(win), w = 0, t = 0;
    S.all('salesActuals').forEach(function (s) {
      if (!set.has(s.period)) return;
      var c = cust[s.customerId]; if (!c) return;
      w += s.revenue || 0; t += (s.revenue || 0) * (c.paymentDays || 0);
    });
    return w > 0 ? t / w : 45;
  }
  function loanSchedule(l, periods) {
    var T = periods.length, draw = zeros(T), principal = zeros(T), interest = zeros(T);
    var P = n(l.principal), i = n(l.annualRate) / 12, nT = Math.max(1, Math.round(n(l.termMonths, 12))), g = Math.max(0, Math.round(n(l.graceMonths)));
    if (!P || !l.drawPeriod) return { draw: draw, principal: principal, interest: interest };
    var d = J.diff(periods[0], l.drawPeriod);
    if (d >= 0 && d < T) draw[d] += P;
    var bal = P, A0 = i > 0 ? P * i / (1 - Math.pow(1 + i, -nT)) : P / nT;
    for (var k = 1; k <= g + nT; k++) {
      var t = d + k, intr = bal * i, pr = 0;
      if (k > g) {
        if (l.method === 'اصل مساوی') pr = P / nT;
        else if (l.method === 'یکجا در سررسید') pr = k === g + nT ? bal : 0;
        else pr = A0 - intr;
      }
      pr = Math.min(bal, Math.max(0, pr));
      if (t >= 0 && t < T) { interest[t] += intr; principal[t] += pr; }
      bal -= pr;
      if (bal <= 1e-6) break;
    }
    return { draw: draw, principal: principal, interest: interest };
  }
  function itemSeries(it, periods) {
    var T = periods.length, out = zeros(T), step = { 'ماهانه': 1, 'فصلی (هر ۳ ماه)': 3, 'شش‌ماهه': 6, 'یک‌باره': 0 }[it.frequency || 'ماهانه'];
    if (step === undefined) step = 1;
    var start = it.startPeriod || periods[0];
    periods.forEach(function (per, t) {
      if (!inRange(per, it.startPeriod, it.endPeriod)) return;
      var k = J.diff(start, per);
      if (k < 0) return;
      if (step === 0 ? k !== 0 : k % step !== 0) return;
      out[t] = n(it.amount) * Math.pow(1 + n(it.growth), t);
    });
    return out;
  }

  /** درآمد و تناژ فروش قابل تحقق (یک تابع برای چرخه، مالی، داشبورد و هلدینگ) */
  function salesValue(rows, periods, qtyOf) {
    var T = periods.length, disc = A.avgDiscount(), revenue = zeros(T), tons = zeros(T);
    rows.forEach(function (r) {
      var p = r.product, w = wOf(p);
      periods.forEach(function (per, t) {
        var q = qtyOf(r, t);
        revenue[t] += q * A.priceAt(p, per) * (1 - disc) * (r.priceMult ? r.priceMult[t] : 1);
        tons[t] += q * w;
      });
    });
    return { revenue: revenue, tons: tons, discount: disc };
  }

  function cash(cfg, periods, dem, cap, mrpRes) {
    var T = periods.length;
    var dso = cfg.creditDays || creditDays();
    var sv = salesValue(dem.rows, periods, function (r, t) { return r.feasible ? r.feasible[t] : r.approved[t]; });
    var revenue = sv.revenue, tons = sv.tons;
    var inflow = {}, outflow = {}, warnings = [];
    if (cfg.openingMissing.length) warnings.push({ level: 'warning', text: 'مانده ابتدای دوره ثبت نشده: ' + cfg.openingMissing.map(function (k) { return { cash: 'موجودی نقد', ar: 'مطالبات', ap: 'بدهی تأمین‌کنندگان' }[k]; }).join('، ') + ' (صفر فرض شد)؛ در «مانده‌های ابتدای دوره» وارد کنید' });
    var coll = zeros(T);
    revenue.forEach(function (v, t) { coll[t] += v * cfg.cashSalesShare; shiftInto(coll, t, v * (1 - cfg.cashSalesShare), dso / 30); });
    inflow['وصول فروش'] = coll;
    if (cfg.openingAR) {
      var ar = zeros(T), mAR = Math.max(1, Math.round(dso / 30));
      for (var t0 = 0; t0 < Math.min(T, mAR); t0++) ar[t0] = cfg.openingAR / mAR;
      inflow['وصول مطالبات ابتدای دوره'] = ar;
    }
    var loans = S.all('loans').map(function (l) { return { loan: l, s: loanSchedule(l, periods) }; });
    var draws = zeros(T), lp = zeros(T), li = zeros(T);
    loans.forEach(function (x) { x.s.draw.forEach(function (v, t) { draws[t] += v; lp[t] += x.s.principal[t]; li[t] += x.s.interest[t]; }); });
    if (sum(draws)) inflow['دریافت تسهیلات'] = draws;
    // مصارف: خرید مواد (قیمت با تورم بهای مواد، همان قیمت MRP و مالی) با پیش‌پرداخت و مهلت پرداخت
    var pay = zeros(T);
    mrpRes.rows.forEach(function (r) {
      if (r.semi) return;
      var sup = r.supplier || {}, adv = n(sup.advancePct), days = sup.paymentDays !== undefined && sup.paymentDays !== null ? n(sup.paymentDays) : cfg.dpoDays;
      r.receipts.forEach(function (q, t) {
        if (!(q > 0)) return;
        var v = q * r.price[t];
        var rel = t - r.leadMonths;
        var isFirm = r.firm && r.firm[t] > 0;
        // دریافت قطعی سفارش‌شده پیش از افق: پیش‌پرداخت آن قبلاً انجام شده است
        if (rel >= 0 || !isFirm) pay[Math.max(0, rel)] += v * adv;
        shiftInto(pay, t, v * (1 - adv), days / 30);
      });
    });
    outflow['پرداخت خرید مواد'] = pay;
    if (cfg.openingAP) {
      var ap = zeros(T), mAP = Math.max(1, Math.round(cfg.dpoDays / 30));
      for (var t1 = 0; t1 < Math.min(T, mAP); t1++) ap[t1] = cfg.openingAP / mAP;
      outflow['پرداخت بدهی‌های ابتدای دوره'] = ap;
    }
    if (sum(lp) || sum(li)) { outflow['بازپرداخت اصل تسهیلات'] = lp; outflow['سود تسهیلات'] = li; }
    var items = S.all('cashItems');
    items.forEach(function (it) {
      var ser = itemSeries(it, periods);
      var bucket = it.direction === 'منابع' ? inflow : outflow;
      var key = it.name || it.category;
      if (bucket[key]) ser.forEach(function (v, t) { bucket[key][t] += v; }); else bucket[key] = ser;
    });
    var inTot = zeros(T), outTot = zeros(T);
    Object.keys(inflow).forEach(function (k) { inflow[k].forEach(function (v, t) { inTot[t] += v; }); });
    Object.keys(outflow).forEach(function (k) { outflow[k].forEach(function (v, t) { outTot[t] += v; }); });
    var net = inTot.map(function (v, t) { return v - outTot[t]; });
    var closing = [], bal = cfg.openingCash;
    net.forEach(function (v) { bal += v; closing.push(bal); });
    var minBal = Math.min.apply(null, closing), minIdx = closing.indexOf(minBal);
    var gap = closing.map(function (c) { return Math.max(0, cfg.minCash - c); });
    return {
      revenue: revenue, tons: tons, dso: dso, inflow: inflow, outflow: outflow, inTot: inTot, outTot: outTot, net: net,
      opening: cfg.openingCash, closing: closing, minBal: minBal, minIdx: minIdx, minCash: cfg.minCash,
      fundingNeed: Math.max.apply(null, gap), deficitMonths: closing.filter(function (c) { return c < cfg.minCash; }).length,
      loans: loans, items: items, warnings: warnings, openingMissing: cfg.openingMissing
    };
  }

  /* ======================= انبار و سیلو ======================= */
  function storageCheck(periods, cap, mr) {
    var T = periods.length, out = [];
    var whs = S.all('warehouses').filter(function (w) { return w.capacityTons > 0; });
    if (!whs.length) return out;
    var fgCap = sum(whs.filter(function (w) { return w.type !== 'مواد اولیه' && w.type !== 'بسته‌بندی'; }).map(function (w) { return w.capacityTons; }));
    var rmCap = sum(whs.filter(function (w) { return w.type === 'مواد اولیه'; }).map(function (w) { return w.capacityTons; }));
    if (fgCap > 0) cap.plan.invTons.forEach(function (v, t) { if (v > fgCap) out.push({ level: 'warning', kind: 'fg', t: t, text: 'موجودی محصول ' + J.label(periods[t]) + ' (' + Math.round(v) + ' تن) از ظرفیت انبار (' + Math.round(fgCap) + ' تن) بیشتر است' }); });
    if (rmCap > 0) {
      periods.forEach(function (_, t) {
        var tons = sum(mr.rows.filter(function (r) { return !r.semi && r.material.type === 'مواد اولیه'; }).map(function (r) { var q = Math.max(0, r.projected[t]); return r.material.uom === 'تن' ? q : r.material.uom === 'کیلوگرم' ? q / 1000 : 0; }));
        if (tons > rmCap) out.push({ level: 'warning', kind: 'rm', t: t, text: 'موجودی مواد ' + J.label(periods[t]) + ' (' + Math.round(tons) + ' تن) از ظرفیت انبار/سیلو (' + Math.round(rmCap) + ' تن) بیشتر است' });
      });
    }
    return out;
  }

  /* ======================= اجرای کامل ======================= */
  function compute() {
    var key = S.version + '|' + JSON.stringify(S.settings());
    if (cache.key === key && cache.value) return cache.value;
    var cfg = settings();
    var cycle = A.ctx().cycle, periods = J.range(cycle, cfg.months), T = periods.length;
    var cls = classes(cfg);
    var dem = demand(cfg, periods);
    // تخصیص ماده ← ظرفیت؛ ماده آزادشده به‌خاطر محدودیت ظرفیت دوباره تخصیص داده می‌شود (حداکثر ۳ دور)
    var env = envelope(cfg, periods, dem, cls, null), cap = capacity(cfg, periods, dem, cls, env), iter = 1;
    if (env.active) {
      var limits = null;
      for (; iter < 3; iter++) {
        var shortBy = {}, any = false;
        dem.rows.forEach(function (r) {
          if (sum(r.capShort) < 0.5) return;
          var made = r.prodNeed.map(function (q, t) { return Math.max(0, Math.min(q, r.alloc[t] - r.capShort[t])); });
          shortBy[r.product.id] = made; any = true;
        });
        if (!any) break;
        var hasCut = dem.rows.some(function (r) { return sum(r.cut) > 0.5 && !shortBy[r.product.id]; });
        if (!hasCut) break;
        limits = Object.assign({}, limits || {}, shortBy);
        env = envelope(cfg, periods, dem, cls, limits);
        cap = capacity(cfg, periods, dem, cls, env);
      }
    }
    var mr = mrp(cfg, periods, cap, env);
    // مصرف واقعی ماده کلیدی از برنامه نهایی (تقاضا + ذخیره اطمینان)
    if (env.active) env.keys.forEach(function (k) {
      var row = mr.rows.filter(function (x) { return x.material.id === k.material.id; })[0];
      if (!row) return;
      var carry = k.opening;
      k.used = row.gross.slice();
      for (var t = 0; t < T; t++) {
        k.avail[t] = carry + k.arrivals[t] + k.onOrderArr[t];
        k.closing[t] = k.avail[t] - k.used[t];
        carry = k.closing[t];
      }
      k.surplus = Math.max(0, k.closing[T - 1] - k.ss);
    });
    var prodMap = {}, demMap = {};
    cap.plan.rows.forEach(function (r) { if (!r.byproduct) prodMap[r.product.id] = r.production; demMap[r.product.id] = r.demand; });
    var cp = IBP.pc.coproducts(periods, prodMap, demMap);
    var cs = cash(cfg, periods, dem, cap, mr);
    var storage = storageCheck(periods, cap, mr);
    var warnings = [].concat(dem.warnings, (cap.materialGate.warnings || []), cs.warnings, storage, icStaleness(cycle, env),
      cp.errors.map(function (e) { return { level: 'critical', text: e.text }; }),
      mr.rows.filter(function (r) { return r.ignoredOnOrder > 0; }).map(function (r) { return { level: 'info', text: 'سفارش در راه «' + r.material.name + '» در موجودی مواد نادیده گرفته شد چون ردیف «سفارش‌شده» در برنامه ورود دارد (بدون شمارش دوباره)' }; }));
    var out = {
      cfg: cfg, cycle: cycle, periods: periods, steps: steps(cfg.mode), classes: cls,
      demand: dem, envelope: env, capacity: cap, mrp: mr, cash: cs, coproducts: cp, warnings: warnings, iterations: iter,
      kpi: {
        finalTons: dem.totals.final,
        planTons: dem.totals.plan,
        approvedTons: sum(dem.rows.map(function (r) { return sum(r.approved) * wOf(r.product); })),
        feasibleTons: cap.feasibleTons,
        cutTons: env.cutTons || 0,
        capShortTons: sum(dem.rows.map(function (r) { return sum(r.capShort) * wOf(r.product); })),
        avgUtil: cap.plan.kpi.avgUtil, bottlenecks: cap.plan.kpi.bottlenecks,
        revenue: sum(cs.revenue), purchases: sum(mr.purchaseValue), minCash: cs.minBal, minCashMonth: periods[cs.minIdx], fundingNeed: cs.fundingNeed,
        lateOrders: mr.lateCount
      }
    };
    out.kpi.fillRate = out.kpi.planTons > 0 ? out.kpi.feasibleTons / out.kpi.planTons : 1;
    cache = { key: key, value: out };
    return out;
  }

  /* ======================= تأیید برنامه (با نسخه) ======================= */
  /** ثبت برنامه قابل تولید به‌عنوان نسخه «تأییدشده» چرخه جاری؛ هر تأیید یک نسخه با شماره، تأییدکننده، زمان و دلیل */
  function approve(reason) {
    var r = compute(), cycle = r.cycle;
    var keep = S.all('forecasts').filter(function (f) { return !(f.version === 'تأییدشده' && f.cycle === cycle); });
    var recs = [], disc = A.avgDiscount(), snap = {};
    r.demand.rows.forEach(function (row) {
      snap[row.product.id] = [];
      r.periods.forEach(function (per, t) {
        var q = Math.round(row.feasible[t]);
        snap[row.product.id].push(q);
        recs.push({ id: S.uid(), version: 'تأییدشده', cycle: cycle, period: per, productId: row.product.id, qty: q,
          revenue: Math.round(q * A.priceAt(row.product, per) * (1 - disc) * (row.priceMult ? row.priceMult[t] : 1)), method: 'چرخه IBP' });
      });
    });
    S.replaceAll('forecasts', keep.concat(recs));
    S.setMeta('icRequests', icRequests(r));
    S.setMeta('icCommitments', icCommitments(r));
    var who = IBP.server && IBP.server.user ? (IBP.server.user() || {}).name : null;
    var hist = (S.meta('flowApprovals') || []).filter(function (x) { return x && x.cycle; });
    var no = hist.filter(function (x) { return x.cycle === cycle; }).length + 1;
    var entry = { no: no, cycle: cycle, at: new Date().toISOString(), by: who || null, reason: reason || '', tons: r.kpi.feasibleTons, finalTons: r.kpi.finalTons, revenue: r.kpi.revenue, snapshot: snap };
    hist.push(entry);
    S.setMeta('flowApprovals', hist.slice(-60));
    S.setMeta('flowApproval', { cycle: cycle, no: no, at: entry.at, tons: entry.tons, finalTons: entry.finalTons, revenue: entry.revenue, by: entry.by, reason: entry.reason });
    return S.flush();
  }
  function approvalHistory(cycle) {
    cycle = cycle || A.ctx().cycle;
    return (S.meta('flowApprovals') || []).filter(function (x) { return x.cycle === cycle; });
  }
  /** مقایسه دو نسخه تأیید (تن هر محصول) */
  function compareApprovals(a, b) {
    var out = [];
    var A1 = a.snapshot || {}, B1 = b.snapshot || {};
    Object.keys(Object.assign({}, A1, B1)).forEach(function (pid) {
      var p = S.get('products', pid); if (!p) return;
      var qa = sum(A1[pid] || []), qb = sum(B1[pid] || []);
      if (Math.abs(qa - qb) > 0.5) out.push({ product: p, a: qa * wOf(p), b: qb * wOf(p), diff: (qb - qa) * wOf(p) });
    });
    return out.sort(function (x, y) { return Math.abs(y.diff) - Math.abs(x.diff); });
  }

  /* ======================= جریان‌های درون‌گروهی (زنجیره گندم و …) ======================= */
  /** هشدار کهنگی داده درون‌گروهی: نیاز خریداران یا برنامه تحویل تأمین‌کننده از چرخه قبل یا بیش از ۳۰ روز پیش */
  var IC_STALE_DAYS = 30;
  function icStaleness(cycle, env) {
    var out = [], now = Date.now();
    var age = function (iso) { return iso ? Math.floor((now - Date.parse(iso)) / 864e5) : null; };
    var icProducts = S.all('products').filter(function (p) { return p.intercompany && p.active !== false; });
    var icd = S.meta('icDemand');
    if (icProducts.length) {
      if (!icd) out.push({ level: 'warning', text: 'نیاز شرکت‌های خریدار گروه هنوز دریافت نشده؛ کالاهای درون‌گروهی با پیش‌بینی آماری حساب شده‌اند («دریافت نیاز شرکت‌های خریدار»)' });
      else {
        if (icd.cycle !== cycle) out.push({ level: 'warning', text: 'نیاز شرکت‌های خریدار مربوط به چرخه قبل است؛ دوباره دریافت کنید' });
        else if (age(icd.at) > IC_STALE_DAYS) out.push({ level: 'warning', text: 'نیاز شرکت‌های خریدار ' + F.num(age(icd.at)) + ' روز پیش دریافت شده؛ دوباره دریافت کنید' });
        (icd.sources || []).filter(function (x) { return x.stale; }).forEach(function (x) {
          out.push({ level: 'warning', text: 'برنامه ' + x.companyName + ' برای «' + x.material + '» از چرخه قبل است (هنوز برنامه چرخه جاری را منتشر یا تأیید نکرده)' });
        });
        (icd.sources || []).filter(function (x) { return !x.stale && !x.approvedAt; }).forEach(function (x) {
          out.push({ level: 'info', text: 'نیاز ' + x.companyName + ' برای «' + x.material + '» هنوز تأیید نشده (مبنا: ' + x.basis + ')' });
        });
      }
    }
    var icKeys = ((env && env.keys) || []).filter(function (k) { return k.material.internalCompany; });
    if (icKeys.length) {
      var imp = S.meta('icSupplyImport');
      if (!imp) out.push({ level: 'warning', text: 'برنامه تحویل تأمین‌کننده گروه (' + icKeys.map(function (k) { return k.material.name; }).join('، ') + ') هنوز دریافت نشده' });
      else {
        if (imp.cycle !== cycle) out.push({ level: 'warning', text: 'برنامه تحویل تأمین‌کننده گروه مربوط به چرخه قبل است؛ دوباره دریافت کنید' });
        else if (age(imp.at) > IC_STALE_DAYS) out.push({ level: 'warning', text: 'برنامه تحویل تأمین‌کننده گروه ' + F.num(age(imp.at)) + ' روز پیش دریافت شده؛ دوباره دریافت کنید' });
        (imp.items || []).filter(function (x) { return x.cycle !== cycle; }).forEach(function (x) {
          out.push({ level: 'warning', text: x.company + ' برای «' + x.material + '» هنوز برنامه چرخه جاری را منتشر نکرده؛ برنامه چرخه قبل به کار رفت' });
        });
      }
    }
    return out;
  }

  function kgOf(q, m) { return m.uom === 'تن' ? q * 1000 : q; }
  /**
   * نیاز این شرکت به کالای شرکت‌های دیگر گروه (کیلوگرم در ماه):
   *   byCompany — نیاز بدون محدودیت (از تقاضای نهایی، نه برنامه محدودشده)، خالص از موجودی همان ماده و
   *               به اندازه زمان تحویل زودتر؛ شرکت تأمین‌کننده با همین برنامه‌ریزی می‌کند
   *   approved  — نیاز برنامه تأییدشده (محدودشده) برای اطلاع
   */
  function icRequests(r) {
    var byCompany = {}, approved = {}, T = r.periods.length;
    var coef = IBP.pc.baseCoefficients(), stock = IBP.pc.materialStock();
    S.all('materials').forEach(function (m) {
      var code = String(m.internalCompany || '').toUpperCase(), pc = m.internalProductCode;
      if (!code || !pc) return;
      var need = zeros(T);
      r.demand.rows.forEach(function (row) {
        var c = (coef[row.product.id] || {})[m.id]; if (!c) return;
        row.prodNeed0.forEach(function (q, t) { need[t] += q * c; });
      });
      // خالص از موجودی ماده نزد خریدار
      var inv = stock[m.id] || 0;
      need = need.map(function (q) { var u = Math.min(inv, q); inv -= u; return q - u; });
      var shift = Math.max(0, Math.round(IBP.pc.leadDays(m).L / 30));
      var kg = (byCompany[code] = byCompany[code] || {})[pc] = {};
      need.forEach(function (q, t) { var tt = Math.max(0, t - shift); if (q > 0) kg[r.periods[tt]] = (kg[r.periods[tt]] || 0) + Math.round(kgOf(q, m)); });
      var row = r.mrp.rows.filter(function (x) { return x.material.id === m.id; })[0];
      var ak = (approved[code] = approved[code] || {})[pc] = {};
      if (row) row.gross.forEach(function (q, t) { if (q > 0) ak[r.periods[t]] = Math.round(kgOf(q, m)); });
    });
    return { cycle: r.cycle, at: new Date().toISOString(), source: 'چرخه IBP', basis: 'نیاز بدون محدودیت', byCompany: byCompany, approved: approved };
  }
  /** تعهد این شرکت (تأمین‌کننده) به هر خریدار: سهم هر خریدار از برنامه قابل تولید هر کالا به نسبت نیاز او */
  function icCommitments(r) {
    var icd = S.meta('icDemand');
    if (!icd || !icd.byBuyer) return null;
    var out = {};
    r.demand.rows.forEach(function (row) {
      var p = row.product, per = r.periods;
      var buyers = Object.keys(icd.byBuyer).filter(function (b) { return icd.byBuyer[b][p.id]; });
      if (!buyers.length) return;
      per.forEach(function (pp, t) {
        var needs = buyers.map(function (b) { return icd.byBuyer[b][p.id][pp] || 0; });
        var tot = sum(needs);
        if (!(tot > 0)) return;
        // سهم گروه از برنامه قابل تولید (تا سقف نیاز کل گروه) به نسبت نیاز هر خریدار
        var avail = Math.min(row.feasible[t], tot);
        buyers.forEach(function (b, i) {
          var q = Math.floor(avail * needs[i] / tot);
          if (q <= 0) return;
          var o = ((out[b] = out[b] || {})[p.code] = out[b][p.code] || {});
          o[pp] = q;
        });
      });
    });
    return { cycle: r.cycle, at: new Date().toISOString(), byBuyer: out };
  }
  /**
   * شرکت تأمین‌کننده: نیاز شرکت‌های خریدار گروه به کالاهای این شرکت (به تفکیک خریدار).
   * مبنا به ترتیب: نیاز منتشرشده خریدار (بدون محدودیت) ← برنامه تأییدشده × BOM ← برنامه اجماعی × BOM
   */
  function fetchIcDemand() {
    var H = IBP.holding, me = String(S.settings().companyCode || (H.current() || {}).code || '').toUpperCase();
    var others = H.list().filter(function (c) { return String(c.code).toUpperCase() !== me; });
    return Promise.all(others.map(function (c) { return H.readCompany(c.code).catch(function () { return null; }); })).then(function (datas) {
      var byProduct = {}, byBuyer = {}, sources = [];
      datas.forEach(function (d) {
        if (!d) return;
        var rec = d.records || {}, cyc = d.settings.cyclePeriod, buyer = String(d.company.code).toUpperCase();
        var mats = (rec.materials || []).filter(function (m) { return String(m.internalCompany || '').toUpperCase() === me && m.internalProductCode; });
        if (!mats.length) return;
        var pub = d.meta && d.meta.icRequests, mine = pub && pub.cycle === cyc && pub.byCompany ? pub.byCompany[me] : null;
        var ver = (rec.forecasts || []).some(function (f) { return f.version === 'تأییدشده' && f.cycle === cyc; }) ? 'تأییدشده' : 'اجماعی';
        var plan = new Map();
        (rec.forecasts || []).forEach(function (f) { if (f.version === ver && f.cycle === cyc) plan.set(f.productId + '|' + f.period, (plan.get(f.productId + '|' + f.period) || 0) + (f.qty || 0)); });
        var appr = d.meta && d.meta.flowApproval;
        mats.forEach(function (m) {
          var target = S.byCode('products', m.internalProductCode);
          if (!target || !(target.unitWeightKg > 0)) return;
          var kg = {}, basis;
          if (mine && mine[m.internalProductCode]) { kg = mine[m.internalProductCode]; basis = pub.basis === 'نیاز بدون محدودیت' ? 'نیاز منتشرشده (بدون محدودیت)' : 'نیاز منتشرشده'; }
          else {
            basis = 'برنامه ' + ver + ' × BOM';
            var periods = [];
            plan.forEach(function (_, k) { var per = +k.split('|')[1]; if (periods.indexOf(per) < 0) periods.push(per); });
            (rec.bom || []).filter(function (b) { return b.materialId === m.id; }).forEach(function (b) {
              periods.forEach(function (per) { kg[per] = (kg[per] || 0) + (plan.get(b.productId + '|' + per) || 0) * (b.qtyPer || 0) * (1 + (b.scrap || 0)) * (m.uom === 'تن' ? 1000 : 1); });
            });
          }
          var row = byProduct[target.id] = byProduct[target.id] || {};
          var brow = (byBuyer[buyer] = byBuyer[buyer] || {})[target.id] = (byBuyer[buyer][target.id] || {});
          Object.keys(kg).forEach(function (per) {
            var u = Math.round(kg[per] / target.unitWeightKg * 1000) / 1000;   // بدون گرد کردن به واحد: سهم هر خریدار از نیاز واقعی او بیشتر نشود
            row[per] = (row[per] || 0) + u; brow[per] = (brow[per] || 0) + u;
          });
          sources.push({ company: d.company.code, companyName: d.company.name, material: m.name, product: target.code, basis: basis, cycle: cyc,
            stale: cyc !== A.ctx().cycle, publishedAt: pub && pub.at || null, approvedAt: appr && appr.cycle === cyc ? appr.at : null, tons: 0 });
        });
      });
      var horizon = J.range(A.ctx().cycle, 12);
      sources.forEach(function (x) {
        var p = S.byCode('products', x.product), t = (byBuyer[String(x.company).toUpperCase()] || {})[(p || {}).id] || {};
        x.tons = horizon.reduce(function (a, per) { return a + (t[per] || 0); }, 0) * ((p && p.unitWeightKg) || 1000) / 1000;
      });
      var out = { cycle: A.ctx().cycle, at: new Date().toISOString(), byProduct: byProduct, byBuyer: byBuyer, sources: sources };
      S.setMeta('icDemand', Object.keys(byProduct).length ? out : null);
      return out;
    });
  }
  /**
   * شرکت خریدار: برنامه ورود مواد درون‌گروهی از شرکت تأمین‌کننده — فقط سهم همین شرکت:
   *   تعهد تأمین‌کننده به این خریدار (پس از تأیید برنامه تأمین‌کننده) ← در نبود تعهد: برنامه تأمین‌کننده × سهم نیاز این خریدار
   */
  function fetchIcSupply(materialIds) {
    var H = IBP.holding, cycle = A.ctx().cycle, periods = J.range(cycle, 12);
    var me = String(S.settings().companyCode || (H.current() || {}).code || '').toUpperCase();
    var mats = S.all('materials').filter(function (m) { return m.internalCompany && m.internalProductCode && (!materialIds || materialIds.indexOf(m.id) >= 0); });
    var codes = [];
    mats.forEach(function (m) { var c = String(m.internalCompany).toUpperCase(); if (codes.indexOf(c) < 0) codes.push(c); });
    return Promise.all(codes.map(function (c) { return H.readCompany(c).catch(function () { return null; }); })).then(function (datas) {
      var byCode = {}, done = [];
      datas.forEach(function (d, i) { if (d) byCode[codes[i]] = d; });
      var purchases = S.all('materialPurchases');
      mats.forEach(function (m) {
        var d = byCode[String(m.internalCompany).toUpperCase()];
        if (!d) return;
        var rec = d.records || {}, cyc = d.settings.cyclePeriod, meta = d.meta || {};
        var prod = (rec.products || []).filter(function (p) { return String(p.code) === String(m.internalProductCode); })[0];
        if (!prod) return;
        var kgPer = prod.unitWeightKg || 1000, conv = m.uom === 'تن' ? 1 / 1000 : m.uom === 'کیلوگرم' ? 1 : 1 / kgPer;
        var commit = meta.icCommitments && meta.icCommitments.cycle === cyc && meta.icCommitments.byBuyer ? meta.icCommitments.byBuyer[me] : null;
        var q = {}, basis, firm;
        if (commit) {
          q = commit[prod.code] || {};
          basis = 'تعهد ' + d.company.name + ' به این شرکت';
          firm = true;
        } else {
          var ver = (rec.forecasts || []).some(function (f) { return f.version === 'تأییدشده' && f.cycle === cyc && f.productId === prod.id; }) ? 'تأییدشده' : 'اجماعی';
          var whole = {};
          (rec.forecasts || []).forEach(function (f) { if (f.version === ver && f.cycle === cyc && f.productId === prod.id) whole[f.period] = (whole[f.period] || 0) + (f.qty || 0); });
          // سهم این خریدار از نیاز گروه ثبت‌شده نزد تأمین‌کننده
          var icd = meta.icDemand, mineN = icd && icd.byBuyer && icd.byBuyer[me] ? icd.byBuyer[me][prod.id] : null, all = icd && icd.byProduct ? icd.byProduct[prod.id] : null;
          Object.keys(whole).forEach(function (per) {
            var share = mineN && all && all[per] > 0 ? Math.min(1, (mineN[per] || 0) / all[per]) : (icd && icd.byBuyer ? 0 : 1);
            q[per] = whole[per] * share;
          });
          basis = 'برنامه ' + ver + ' ' + d.company.name + (mineN ? ' × سهم این شرکت' : '');
          firm = ver === 'تأییدشده';
        }
        purchases = purchases.filter(function (x) { return x.materialId !== m.id || periods.indexOf(x.period) < 0; });
        periods.forEach(function (per) {
          var v = (q[per] || 0) * kgPer * conv;
          if (v > 0) purchases.push({ id: S.uid(), materialId: m.id, period: per, qty: Math.round(v), unitPrice: null, status: firm ? 'قطعی' : 'برنامه‌ای', poNumber: 'IC-' + d.company.code + '-' + cyc });
        });
        var appr = meta.flowApproval;
        done.push({ material: m.name, company: d.company.name, basis: basis, cycle: cyc, stale: cyc !== cycle,
          approvedAt: appr && appr.cycle === cyc ? appr.at : null, approvalNo: appr && appr.cycle === cyc ? appr.no : null,
          tons: periods.reduce(function (a, per) { return a + (q[per] || 0) * kgPer / 1000; }, 0) });
      });
      S.replaceAll('materialPurchases', purchases);
      S.setMeta('icSupplyImport', { at: new Date().toISOString(), cycle: cycle, items: done.map(function (x) { return { material: x.material, company: x.company, cycle: x.cycle, approvedAt: x.approvedAt, tons: x.tons }; }) });
      return done;
    });
  }

  /** وضعیت آماده بودن داده‌ها برای هر مرحله */
  function readiness() {
    var cfg = settings(), cycle = A.ctx().cycle;
    var months = A.periodsWithSales().filter(function (p) { return p < cycle; }).length;
    var active = S.all('products').filter(function (p) { return p.active !== false && p.lifecycle !== 'توقف' && !IBP.pc.isByproduct(p.id); });
    var statMap = A.forecastMap('آماری', cycle);
    var withStat = active.filter(function (p) { return statMap.get(p.id); }).length;
    var run = S.meta('statRun');
    var staleStat = !run || run.cycle !== cycle || withStat < active.length;
    var keys = anchors(cfg);
    var purchases = S.all('materialPurchases').filter(function (x) { return keys.some(function (k) { return k.id === x.materialId; }); }).length;
    // ارجاع‌های بی‌صاحب
    var has = function (ent) { var s = {}; S.all(ent).forEach(function (x) { s[x.id] = true; }); return s; };
    var P = has('products'), M = has('materials'), R = has('resources');
    var orphans = S.all('bom').filter(function (b) { return !P[b.productId] || !M[b.materialId]; }).length +
      S.all('routings').filter(function (r) { return !P[r.productId] || !R[r.resourceId]; }).length +
      S.all('materialPurchases').filter(function (x) { return !M[x.materialId]; }).length +
      S.all('inventory').filter(function (x) { return !P[x.productId]; }).length +
      S.all('processYields').filter(function (x) { return !M[x.inputMaterialId] || (x.outputProductId && !P[x.outputProductId]); }).length;
    var ob = openingBalances(S.settings());
    return [
      { id: 'products', label: 'محصولات فعال', ok: active.length > 0, value: active.length },
      { id: 'sales', label: 'فروش گذشته (ماه)', ok: months >= 12, warn: months > 0 && months < 24, value: months },
      { id: 'stat', label: 'پیش‌بینی پایه (محصولات فعال)', ok: withStat >= active.length && active.length > 0, warn: withStat > 0 && staleStat, value: withStat + ' از ' + active.length,
        hint: staleStat ? 'پیش‌بینی پایه را دوباره اجرا کنید' : '' },
      { id: 'bom', label: 'فهرست مواد (BOM)', ok: S.count('bom') > 0 || S.count('processYields') > 0, value: S.count('bom') },
      { id: 'routings', label: 'مسیر تولید و ظرفیت خطوط', ok: S.count('routings') > 0 && S.count('resources') > 0, value: S.count('resources') },
      { id: 'keys', label: 'ماده کلیدی', ok: cfg.mode !== 'supply' || keys.length > 0, value: keys.length, hide: cfg.mode !== 'supply' },
      { id: 'purchases', label: 'برنامه ورود ماده کلیدی', ok: cfg.mode !== 'supply' || purchases > 0, value: purchases, hide: cfg.mode !== 'supply' },
      { id: 'orphans', label: 'ارجاع بی‌صاحب (BOM، مسیر، خرید، موجودی)', ok: orphans === 0, value: orphans, hide: orphans === 0 },
      { id: 'opening', label: 'مانده‌های ابتدای دوره (نقد، مطالبات، بدهی)', ok: ob.cash !== null && ob.ar !== null && ob.ap !== null, value: [ob.cash, ob.ar, ob.ap].filter(function (x) { return x !== null; }).length + ' از ۳' },
      { id: 'cash', label: 'اقلام منابع و مصارف', ok: S.count('cashItems') > 0, value: S.count('cashItems') }
    ].filter(function (x) { return !x.hide; });
  }

  /** پیشنهاد برنامه ورود ماده کلیدی برای پوشش تقاضای نهایی (بدون محدودیت) */
  function suggestPurchases(materialId) {
    var cfg = settings(), cycle = A.ctx().cycle, periods = J.range(cycle, cfg.months);
    var cls = classes(cfg), dem = demand(cfg, periods);
    var env = envelope(Object.assign({}, cfg, { mode: 'supply' }), periods, dem, cls);
    var k = (env.keys || []).filter(function (x) { return x.material.id === materialId; })[0];
    if (!k) return [];
    var stock = k.opening;
    var lt = IBP.pc.ltMonths(IBP.pc.leadDays(k.material).L);
    var moq = n(k.material.moq), mult = n(k.material.orderMultiple);
    return periods.map(function (per, t) {
      var after = stock + k.onOrderArr[t] - k.req[t], q = 0;
      if (after < k.ss) q = IBP.pc.orderQty(k.ss - after, moq, mult);
      stock = after + q;
      return { period: per, qty: Math.round(q), late: t < lt && q > 0 };
    });
  }

  IBP.flow = {
    ROLE_ORDER: ROLE_ORDER, SL_DEFAULT: SL_DEFAULT, POLICIES: POLICIES, MODE_LABEL: MODE_LABEL,
    settings: settings, anchors: anchors, steps: steps, classes: classes, safetyStock: safetyStock, relError: relError,
    ssFunction: ssFunction, materialGate: materialGate, mrpCore: mrpCore, mrpFor: mrpFor, salesValue: salesValue,
    keyCoefficients: keyCoefficients, loanSchedule: loanSchedule, itemSeries: itemSeries, shiftInto: shiftInto,
    compute: compute, approve: approve, approvalHistory: approvalHistory, compareApprovals: compareApprovals,
    readiness: readiness, suggestPurchases: suggestPurchases,
    icRequests: icRequests, icCommitments: icCommitments, fetchIcDemand: fetchIcDemand, fetchIcSupply: fetchIcSupply,
    invalidate: function () { cache = { key: null, value: null }; clsCache = { v: -1 }; }
  };
})(window.IBP = window.IBP || {});
