/*
 * چرخه ساده و یکپارچه IBP (نسخه ۱): موتور محاسبه همه مراحل، از تقاضا تا جریان نقدینگی.
 *
 * دو نوع کسب‌وکار:
 *   ماده‌محور (supply)  — زرنام (ذرت)، زرماکارون (گندم)، روغن (جوانه و روغن خام)، آرد زر (گندم):
 *       موجودی و برنامه ورود «ماده کلیدی» سقف تناژ قابل تولید را می‌سازد؛ تقاضای تأییدشده درون این سقف
 *       بین محصولات تخصیص داده می‌شود.
 *   تقاضامحور (demand)  — زرکام و مهستان: از تقاضای نهایی به نیاز تولید و مواد می‌رسیم.
 *
 * زنجیره محاسبه (همه پویا؛ با هر تغییر داده یا تنظیمات دوباره محاسبه می‌شود):
 *   ۱) پیش‌بینی پایه (Zero forecast)   = خروجی آماری با بک‌تست و انتخاب بهترین روش (IBP.forecast)
 *   ۲) لایه تجاری                       = × Π(۱ + اثر پروموشن/طرح فروش فعال در آن ماه)
 *   ۳) لایه ذینفعان                     = به ترتیب نقش (فروش ← بازاریابی ← … ← مدیرعامل): درصد تغییر یا مقدار جایگزین
 *   ۴) تقاضای نهایی (بدون محدودیت)
 *   ۵) محدودیت ماده کلیدی (فقط ماده‌محور) = تخصیص ماده در دسترس به محصولات (اولویت حاشیه، ABC یا تناسبی)
 *   ۶) ظرفیت‌سنجی                       = برنامه تولید با محدودیت ظرفیت خطوط و اضافه‌کاری (IBP.supply)
 *   ۷) MRP                             = نیاز مواد، مواد نیمه‌ساخته، ذخیره اطمینان، سفارش با MOQ و زمان تأمین
 *   ۸) جریان نقدینگی ۱۲ ماه             = منابع (وصول فروش، تسهیلات، سایر) − مصارف (خرید با شرایط پرداخت، اقساط، حقوق، سایر)
 *
 * ذخیره اطمینان (روش استاندارد با عدم قطعیت تقاضا و زمان تأمین):
 *   SS = z × √( L × σd² + d̄² × σL² )
 *   z از سطح خدمت ماتریس ABC×XYZ هر کالا؛ σd = خطای پیش‌بینی (RMSE بک‌تست) بر حسب واحد ماهانه؛
 *   L و σL میانگین و انحراف معیار زمان تأمین بر حسب ماه (برای محصول: زمان تولید + دوره بازبینی).
 */
(function (IBP) {
  'use strict';

  var J = IBP.jalali, S = IBP.store, A = IBP.analytics;
  var cache = { key: null, value: null };

  var ROLE_ORDER = ['مدیر فروش', 'مدیر بازاریابی', 'مدیر بازرگانی', 'مدیر کارخانه', 'مدیر مالی', 'مدیرعامل', 'هیئت‌مدیره'];
  var SL_DEFAULT = { AX: 0.98, AY: 0.97, AZ: 0.95, BX: 0.96, BY: 0.95, BZ: 0.92, CX: 0.93, CY: 0.9, CZ: 0.85 };
  var POLICIES = { margin: 'بیشترین حاشیه سود به ازای هر کیلو ماده کلیدی', abc: 'اولویت کلاس ABC و سپس قیمت', proportional: 'تناسبی (همه محصولات به یک نسبت)' };
  var MODE_LABEL = { supply: 'ماده‌محور', demand: 'تقاضامحور' };

  function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] || 0; return s; }
  function zeros(n) { return new Array(n).fill(0); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function n(v, d) { v = Number(v); return isFinite(v) ? v : (d || 0); }
  function inRange(per, a, b) { return (!a || per >= a) && (!b || per <= b); }

  /* ======================= تنظیمات و حالت شرکت ======================= */
  function settings() {
    var st = S.settings();
    var tplPlan = IBP.templates && IBP.templates.planOf ? IBP.templates.planOf(st.templateId || st.companyCode || '') : { mode: 'demand' };
    return {
      mode: st.planMode || tplPlan.mode || 'demand',
      months: 12,
      policy: st.allocPolicy || 'margin',
      reserveKeySS: st.reserveKeySS !== false,
      sl: Object.assign({}, SL_DEFAULT, st.slMatrix || {}),
      fgReviewDays: st.fgReviewDays !== undefined ? st.fgReviewDays : 7,
      prodLeadDays: st.productionLeadDays || 7,
      prodLeadStdDays: st.productionLeadStdDays !== undefined ? st.productionLeadStdDays : 2,
      openingCash: n(st.openingCash), minCash: n(st.minCash),
      cashSalesShare: st.cashSalesShare !== undefined ? st.cashSalesShare : 0.2,
      creditDays: st.creditDays || null,
      openingAR: n(st.openingAR), openingAP: n(st.openingAP),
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
    return out;
  }

  /** ذخیره اطمینان استاندارد: z × √(L·σd² + d̄²·σL²) */
  function safetyStock(z, d, sd, L, sL) {
    return z * Math.sqrt(Math.max(0, L) * sd * sd + d * d * sL * sL);
  }

  /** خطای نسبی پیش‌بینی هر محصول: RMSE نسبی بک‌تست روش منتخب؛ در نبود آن ضریب تغییرات فروش ۱۲ ماه */
  function relError(p, cycle) {
    var run = S.meta('statRun');
    var rp = run && run.cycle === cycle && run.products ? run.products[p.id] : null;
    var rel = null;
    if (rp) { var mt = rp.metrics && rp.metrics[rp.method]; rel = mt && mt.rmse !== null && mt.rmse !== undefined ? mt.rmse : rp.score; }
    if (rel === null || rel === undefined || !isFinite(rel)) {
      var si = A.salesIndex(), ys = J.range(J.addMonths(cycle, -12), 12).map(function (per) { var m = si.get(per), v = m && m.get(p.id); return v ? v.qty : 0; });
      var mu = sum(ys) / 12, sd = Math.sqrt(ys.reduce(function (a, v) { return a + (v - mu) * (v - mu); }, 0) / 12);
      rel = mu > 0 ? Math.min(1, sd / mu) : 0.3;
    }
    return clamp(rel, 0.03, 1.2);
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

    var rows = products.map(function (p) {
      var m = stat.get(p.id);
      var base = periods.map(function (per) { return m ? (m.get(per) || 0) : 0; });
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
        ic: afterPromo.map(function (v, t) { return v - afterPromo0[t]; }), icSource: icRow ? true : false,
        product: p, base: base, lo: periods.map(function (per) { return (lh[per] || [])[0]; }), hi: periods.map(function (per) { return (lh[per] || [])[1]; }),
        promo: afterPromo0.map(function (v, t) { return v - base[t]; }), priceMult: priceMult,
        cur: afterPromo.slice(), byRole: {}
      };
    });

    // نظر ذینفعان به ترتیب نقش؛ مقدار جایگزین در سطح خانواده/شرکت به نسبت مقدار فعلی پخش می‌شود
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
      r.stake = periods.map(function (_, t) { return r.final[t] - r.base[t] - r.promo[t] - r.ic[t]; });
      var w = (r.product.unitWeightKg || 0) / 1000;
      r.tons = { base: sum(r.base) * w, promo: sum(r.promo) * w, ic: sum(r.ic) * w, stake: sum(r.stake) * w, final: sum(r.final) * w };
      delete r.cur;
    });
    var tons = function (key) { return sum(rows.map(function (r) { return r.tons[key]; })); };
    var roleTons = {};
    roles.forEach(function (role) { roleTons[role] = sum(rows.map(function (r) { return r.byRole[role] ? sum(r.byRole[role]) * (r.product.unitWeightKg || 0) / 1000 : 0; })); });
    return {
      hasStat: hasStat, rows: rows, roles: roles, roleTons: roleTons,
      totals: { base: tons('base'), promo: tons('promo'), ic: tons('ic'), stake: tons('stake'), final: tons('final') },
      icDemand: icd || null,
      monthlyTons: periods.map(function (_, t) { return sum(rows.map(function (r) { return r.final[t] * (r.product.unitWeightKg || 0) / 1000; })); }),
      promos: promos, inputs: inputs
    };
  }

  /* ======================= ۵: ماده کلیدی و تخصیص ======================= */
  /** مصرف ماده کلیدی برای یک واحد هر محصول (با مواد نیمه‌ساخته و ضایعات) */
  function keyCoefficients(keys) {
    var mats = {};
    S.all('materials').forEach(function (m) { mats[m.id] = m; });
    var keyIds = keys.map(function (k) { return k.id; });
    function conv(mid, depth) {
      var out = {};
      if (depth > 6 || !mats[mid]) return out;
      if (keyIds.indexOf(mid) >= 0) { out[mid] = 1; return out; }
      var m = mats[mid];
      if (m.madeFromId) {
        var sub = conv(m.madeFromId, depth + 1);
        Object.keys(sub).forEach(function (k) { out[k] = sub[k] * (m.madeFromRatio || 1); });
      }
      return out;
    }
    var coef = {};
    S.all('bom').forEach(function (b) {
      var c = conv(b.materialId, 0);
      Object.keys(c).forEach(function (k) {
        var row = coef[b.productId] = coef[b.productId] || {};
        row[k] = (row[k] || 0) + (b.qtyPer || 0) * (1 + (b.scrap || 0)) * c[k];
      });
    });
    return coef;
  }

  function envelope(cfg, periods, dem, cls) {
    var T = periods.length, keys = anchors(cfg);
    var res = { keys: keys, mode: cfg.mode, active: cfg.mode === 'supply' && keys.length > 0 };
    var rows = dem.rows;
    var inv = A.inventoryByProduct();
    // نیاز تولید: تقاضای نهایی پس از مصرف موجودی کالای ساخته‌شده (از ماه اول)
    rows.forEach(function (r) {
      var stock = inv.get(r.product.id) || 0;
      r.fgUse = zeros(T); r.prodNeed = zeros(T);
      r.final.forEach(function (d, t) { var u = Math.min(stock, d); stock -= u; r.fgUse[t] = u; r.prodNeed[t] = d - u; });
    });
    if (!res.active) {
      rows.forEach(function (r) { r.approved = r.final.slice(); r.cut = zeros(T); });
      return res;
    }
    var coef = keyCoefficients(keys);
    var onHand = {}, onOrder = {};
    S.all('materialInventory').forEach(function (x) { onHand[x.materialId] = (onHand[x.materialId] || 0) + (x.qty || 0); onOrder[x.materialId] = (onOrder[x.materialId] || 0) + (x.onOrder || 0); });
    var purchases = S.all('materialPurchases');
    // موجودی مواد نیمه‌ساخته هم معادل ماده کلیدی حساب می‌شود
    var semi = {};
    S.all('materials').forEach(function (m) {
      if (!m.madeFromId || !onHand[m.id]) return;
      var mid = m.madeFromId, ratio = m.madeFromRatio || 1, depth = 0;
      while (mid && depth < 6) {
        if (keys.some(function (k) { return k.id === mid; })) { semi[mid] = (semi[mid] || 0) + onHand[m.id] * ratio; break; }
        var mm = S.get('materials', mid); if (!mm || !mm.madeFromId) break;
        ratio *= mm.madeFromRatio || 1; mid = mm.madeFromId; depth++;
      }
    });
    var K = keys.map(function (k) {
      var arrivals = periods.map(function (per) { return sum(purchases.filter(function (x) { return x.materialId === k.id && x.period === per; }).map(function (x) { return x.qty || 0; })); });
      var price = periods.map(function (per) {
        var xs = purchases.filter(function (x) { return x.materialId === k.id && x.period === per && x.unitPrice; });
        return xs.length ? xs[0].unitPrice : k.unitCost || 0;
      });
      var req = periods.map(function (_, t) { return sum(rows.map(function (r) { return r.prodNeed[t] * ((coef[r.product.id] || {})[k.id] || 0); })); });
      return {
        material: k, opening: (onHand[k.id] || 0) + (semi[k.id] || 0), onHandRaw: onHand[k.id] || 0, semi: semi[k.id] || 0, onOrder: onOrder[k.id] || 0,
        arrivals: arrivals, price: price, req: req, used: zeros(T), avail: zeros(T), usable: zeros(T), closing: zeros(T), short: zeros(T), ss: 0
      };
    });
    // ذخیره اطمینان ماده کلیدی (روش استاندارد) که از تخصیص کنار گذاشته می‌شود
    K.forEach(function (k) {
      var d = sum(k.req) / T;
      var sd = Math.sqrt(sum(rows.map(function (r) {
        var c = (coef[r.product.id] || {})[k.material.id] || 0;
        if (!c) return 0;
        var mu = sum(r.prodNeed) / T, rel = relError(r.product, periods[0]);
        return Math.pow(c * rel * mu, 2);
      })));
      var L = (k.material.leadTimeDays || 0) / 30, sL = (k.material.leadTimeStdDays || 0) / 30;
      var sl = 0.95;
      k.serviceLevel = sl;
      k.ss = cfg.reserveKeySS ? safetyStock(IBP.supply.zOf(sl), d, sd, L, sL) : 0;
      k.sd = sd; k.L = L; k.sL = sL;
    });
    // ترتیب اولویت تخصیص
    var keyCost = {};
    K.forEach(function (k) { keyCost[k.material.id] = k.material.unitCost || 0; });
    var order = rows.slice();
    if (cfg.policy === 'margin') {
      order.forEach(function (r) {
        var p = r.product, c = coef[p.id] || {}, kg = 0;
        Object.keys(c).forEach(function (k) { kg += c[k]; });
        r.priorityScore = kg > 0 ? ((p.unitPrice || 0) - (p.unitCost || 0)) / kg : Infinity;
      });
      order.sort(function (a, b) { return b.priorityScore - a.priorityScore; });
    } else if (cfg.policy === 'abc') {
      var rk = { A: 0, B: 1, C: 2 };
      order.sort(function (a, b) { var ca = cls.get(a.product.id) || {}, cb = cls.get(b.product.id) || {}; return (rk[ca.abc] || 2) - (rk[cb.abc] || 2) || (b.product.unitPrice || 0) - (a.product.unitPrice || 0); });
    }
    rows.forEach(function (r) { r.alloc = zeros(T); });
    var carry = {};
    K.forEach(function (k) { carry[k.material.id] = k.opening + k.onOrder; });
    for (var t = 0; t < T; t++) {
      var left = {};
      K.forEach(function (k) {
        var id = k.material.id;
        k.avail[t] = carry[id] + k.arrivals[t];
        k.usable[t] = Math.max(0, k.avail[t] - k.ss);
        left[id] = k.usable[t];
      });
      if (cfg.policy === 'proportional') {
        var fill = {};
        K.forEach(function (k) { fill[k.material.id] = k.req[t] > 0 ? Math.min(1, left[k.material.id] / k.req[t]) : 1; });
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
        k.used[t] = sum(rows.map(function (r) { return r.alloc[t] * ((coef[r.product.id] || {})[id] || 0); }));
        k.short[t] = Math.max(0, k.req[t] - k.used[t]);
        k.closing[t] = k.avail[t] - k.used[t];
        carry[id] = k.closing[t];
      });
    }
    rows.forEach(function (r) {
      r.approved = r.final.map(function (d, t) { return Math.round(r.fgUse[t] + r.alloc[t]); });
      r.cut = r.final.map(function (d, t) { return d - r.approved[t]; });
      r.keyCoef = coef[r.product.id] || {};
    });
    // تناژ قابل تولید با ترکیب فعلی تقاضا: کل ماده قابل مصرف ÷ مصرف ماده به ازای هر تن محصول
    K.forEach(function (k) {
      var id = k.material.id, tonsDemand = 0, kgUse = 0;
      rows.forEach(function (r) {
        var c = r.keyCoef[id] || 0; if (!c) return;
        var w = (r.product.unitWeightKg || 0) / 1000;
        tonsDemand += sum(r.prodNeed) * w; kgUse += sum(r.prodNeed) * c;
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
    res.cutTons = sum(rows.map(function (r) { return sum(r.cut) * (r.product.unitWeightKg || 0) / 1000; }));
    return res;
  }

  /* ======================= ۶: ظرفیت ======================= */
  function capacity(cfg, periods, dem, cls) {
    var T = periods.length, cycle = periods[0];
    var map = new Map();
    dem.rows.forEach(function (r) { map.set(r.product.id, r.approved); });
    var PL = (cfg.prodLeadDays + cfg.fgReviewDays) / 30, sL = cfg.prodLeadStdDays / 30;
    var ssInfo = {};
    var ssFn = function (p, d, rel0) {
      var c = cls.get(p.id) || { z: IBP.supply.zOf(0.95), sl: 0.95 };
      var rel = relError(p, cycle);
      var shelfM = p.shelfLifeDays ? p.shelfLifeDays / 30 : 99;
      var arr = d.map(function (v, t) {
        var m = d[t + 1] !== undefined ? (v + d[t + 1]) / 2 : v;
        var ss = safetyStock(c.z, m, rel * m, PL, sL);
        return Math.max(0, Math.min(ss, m * Math.max(0.1, shelfM * 0.4)));
      });
      var mu = sum(d) / Math.max(1, d.length);
      ssInfo[p.id] = { z: c.z, sl: c.sl, abc: c.abc, xyz: c.xyz, rel: rel, sd: rel * mu, d: mu, L: PL, sL: sL, ss: sum(arr) / Math.max(1, arr.length),
        days: mu > 0 ? sum(arr) / arr.length / mu * 30 : 0 };
      return arr;
    };
    var res = IBP.supply.scenario({ months: T, demandMap: map, ssFn: ssFn });
    var plan = res.plan;
    // RCCP: ساعت لازم برای کل تقاضای تأییدشده روی خط اصلی (بدون محدودیت)
    var primary = {};
    S.all('routings').forEach(function (r) {
      if (!(r.unitsPerHour > 0)) return;
      var cur = primary[r.productId];
      if (!cur || (r.priority || 1) < (cur.priority || 1)) primary[r.productId] = r;
    });
    var req = {};
    dem.rows.forEach(function (r) {
      var rt = primary[r.product.id]; if (!rt) return;
      var a = req[rt.resourceId] = req[rt.resourceId] || zeros(T);
      r.approved.forEach(function (q, t) { a[t] += q / rt.unitsPerHour; });
    });
    plan.resources.forEach(function (x) {
      x.required = req[x.resource.id] || zeros(T);
      x.rccp = x.required.map(function (h) { return x.cap ? h / x.cap : null; });
    });
    var rowsBy = {};
    plan.rows.forEach(function (r) { rowsBy[r.product.id] = r; });
    dem.rows.forEach(function (r) {
      var pr = rowsBy[r.product.id];
      r.capShort = pr ? pr.shortage.slice() : zeros(T);
      r.feasible = r.approved.map(function (q, t) { return Math.max(0, q - r.capShort[t]); });
      r.ss = pr ? pr.ss : zeros(T);
      r.ssInfo = ssInfo[r.product.id] || null;
    });
    var gaps = [];
    plan.rows.forEach(function (r) {
      r.shortage.forEach(function (q, t) {
        if (q > 0.5) gaps.push({ product: r.product, t: t, period: periods[t], qty: q, tons: q * (r.product.unitWeightKg || 0) / 1000, value: q * (r.product.unitPrice || 0),
          resource: primary[r.product.id] ? S.get('resources', primary[r.product.id].resourceId) : null });
      });
    });
    gaps.sort(function (a, b) { return b.value - a.value; });
    return { plan: plan, mrp0: res.mrp, gaps: gaps, ssInfo: ssInfo, feasibleTons: sum(dem.rows.map(function (r) { return sum(r.feasible) * (r.product.unitWeightKg || 0) / 1000; })) };
  }

  /* ======================= ۷: MRP ======================= */
  function mrp(cfg, periods, cap, env) {
    var T = periods.length, plan = cap.plan;
    var keyIds = env.active ? env.keys.map(function (k) { return k.material.id; }) : [];
    var gross = {}, users = {};
    var prodBy = {};
    plan.rows.forEach(function (r) { prodBy[r.product.id] = r.production; });
    S.all('bom').forEach(function (b) {
      var pr = prodBy[b.productId]; if (!pr) return;
      var g = gross[b.materialId] = gross[b.materialId] || zeros(T);
      for (var t = 0; t < T; t++) {
        var q = pr[t] * (b.qtyPer || 0) * (1 + (b.scrap || 0));
        g[t] += q;
        if (q > 0) { var u = users[b.materialId] = users[b.materialId] || {}; u[b.productId] = (u[b.productId] || 0) + q; }
      }
    });
    // انحراف معیار نیاز هر ماده از خطای پیش‌بینی محصولات مصرف‌کننده (مستقل فرض شده)
    var varOf = {};
    var ssInfo = cap.ssInfo;
    S.all('bom').forEach(function (b) {
      var si = ssInfo[b.productId]; if (!si) return;
      var c = (b.qtyPer || 0) * (1 + (b.scrap || 0));
      varOf[b.materialId] = (varOf[b.materialId] || 0) + Math.pow(c * si.sd, 2);
    });
    var onHand = {}, onOrder = {};
    S.all('materialInventory').forEach(function (r) { onHand[r.materialId] = (onHand[r.materialId] || 0) + (r.qty || 0); onOrder[r.materialId] = (onOrder[r.materialId] || 0) + (r.onOrder || 0); });
    var purchases = S.all('materialPurchases');
    var mats = S.all('materials');
    // ترتیب: نیمه‌ساخته‌ها اول (نیازشان به ماده مبنا اضافه می‌شود)
    var depth = function (m) { var d = 0, x = m; while (x && x.madeFromId && d < 6) { d++; x = S.get('materials', x.madeFromId); } return d; };
    var ordered = mats.slice().sort(function (a, b) { return depth(b) - depth(a); });
    // کلاس ABC مواد بر اساس ارزش مصرف و XYZ بر اساس نوسان نیاز
    var value = {};
    mats.forEach(function (m) { value[m.id] = sum(gross[m.id] || []) * (m.unitCost || 0); });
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
    var rows = [];
    ordered.forEach(function (m) {
      var g = gross[m.id];
      if (!g && keyIds.indexOf(m.id) < 0) return;
      g = g || zeros(T);
      var semi = !!m.madeFromId;
      var sup = S.get('suppliers', m.supplierId);
      var key = keyIds.indexOf(m.id) >= 0;
      var L = semi ? 0 : (m.leadTimeDays || (sup && sup.leadTimeDays) || 0) / 30;
      var sL = semi ? 0 : (m.leadTimeStdDays || (sup && sup.leadTimeStdDays) || 0) / 30;
      var mu = sum(g) / T;
      var sd = Math.sqrt(varOf[m.id] || 0);
      var c = mcls[m.id] || { abc: 'C', xyz: 'Z', sl: 0.95 };
      var z = IBP.supply.zOf(c.sl);
      var ss = semi ? 0 : (S.settings().ssMethod === 'days' ? (m.safetyStockDays || 0) / 30 * mu : safetyStock(z, mu, sd, L, sL));
      var lt = semi ? 0 : Math.max(0, Math.ceil(((m.leadTimeDays || 0) - 5) / 30));
      var moq = semi ? 0 : (m.moq || 0);
      var fixedRec = key ? periods.map(function (per) { return sum(purchases.filter(function (x) { return x.materialId === m.id && x.period === per; }).map(function (x) { return x.qty || 0; })); }) : null;
      var sched = onOrder[m.id] || 0;
      var inv = onHand[m.id] || 0;
      var net = zeros(T), receipts = zeros(T), releases = zeros(T), proj = [], late = [], shortQty = zeros(T), scheduled = zeros(T);
      for (var t = 0; t < T; t++) {
        var rec0 = (t === Math.min(T - 1, Math.max(0, lt - 1)) ? sched : 0);
        scheduled[t] = rec0;
        var avail = inv + rec0 - g[t];
        if (key) {
          avail += fixedRec[t];
          receipts[t] = fixedRec[t];
          if (avail < 0) { shortQty[t] = -avail; }
        } else if (avail < ss) {
          var need = ss - avail;
          net[t] = need;
          var qty = moq > 0 ? Math.ceil(Math.max(need, moq) / moq - 1e-9) * moq : need;
          receipts[t] = qty;
          var rel = t - lt;
          if (rel < 0) { late.push(t); rel = 0; }
          releases[rel] += qty;
          avail += qty;
        }
        inv = avail;
        proj.push(inv);
      }
      if (key) {
        // تاریخ سفارش برنامه خرید ماده کلیدی = ماه ورود منهای زمان تأمین
        // ورودهای زودتر از زمان تأمین پیش از افق سفارش داده شده‌اند
        receipts.forEach(function (q, t) { if (q > 0 && t - lt >= 0) releases[t - lt] += q; });
      }
      // نیاز ماده مبنا از تولید ماده نیمه‌ساخته
      if (semi && m.madeFromId) {
        var bg = gross[m.madeFromId] = gross[m.madeFromId] || zeros(T);
        receipts.forEach(function (q, t) { bg[t] += q * (m.madeFromRatio || 1); });
        varOf[m.madeFromId] = (varOf[m.madeFromId] || 0) + (varOf[m.id] || 0) * Math.pow(m.madeFromRatio || 1, 2);
        var u = users[m.madeFromId] = users[m.madeFromId] || {};
        u['semi:' + m.id] = sum(receipts) * (m.madeFromRatio || 1);
      }
      var priceAt = function (t) {
        if (key) { var xs = purchases.filter(function (x) { return x.materialId === m.id && x.period === periods[t] && x.unitPrice; }); if (xs.length) return xs[0].unitPrice; }
        return m.unitCost || 0;
      };
      rows.push({
        material: m, supplier: sup, key: key, semi: semi, abc: c.abc, xyz: c.xyz, sl: c.sl, z: z,
        gross: g, net: net, receipts: receipts, releases: releases, scheduled: scheduled, projected: proj, ss: ss, sd: sd, d: mu, L: L, sL: sL,
        rop: mu * L + ss, ssDays: mu > 0 ? ss / mu * 30 : 0,
        onHand: onHand[m.id] || 0, onOrder: sched, leadMonths: lt, late: late, short: shortQty, users: users[m.id] || {},
        purchaseValue: receipts.map(function (q, t) { return semi ? 0 : q * priceAt(t); }),
        price: periods.map(function (_, t) { return priceAt(t); })
      });
    });
    rows.sort(function (a, b) { return (b.key - a.key) || (sum(b.purchaseValue) - sum(a.purchaseValue)); });
    return {
      rows: rows,
      purchaseValue: periods.map(function (_, t) { return sum(rows.map(function (r) { return r.purchaseValue[t]; })); }),
      lateCount: rows.filter(function (r) { return r.late.length; }).length,
      shortKeys: rows.filter(function (r) { return r.key && sum(r.short) > 0; }).length
    };
  }

  /* ======================= ۸: جریان نقدینگی ======================= */
  function shiftInto(arr, t, amount, months) {
    // مبلغ ماه t را با تأخیر «months» (کسری) بین دو ماه پخش می‌کند؛ بیرون از افق در نظر گرفته نمی‌شود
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
    var d = J.diff(periods[0], l.drawPeriod);   // ماه دریافت نسبت به ماه اول افق (منفی = قبل)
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

  function cash(cfg, periods, dem, cap, mrpRes) {
    var T = periods.length, disc = A.avgDiscount();
    var dso = cfg.creditDays || creditDays();
    var revenue = zeros(T), tons = zeros(T);
    dem.rows.forEach(function (r) {
      var p = r.product, w = (p.unitWeightKg || 0) / 1000;
      periods.forEach(function (per, t) {
        var q = r.feasible ? r.feasible[t] : r.approved[t];
        revenue[t] += q * A.priceAt(p, per) * (1 - disc) * (r.priceMult ? r.priceMult[t] : 1);
        tons[t] += q * w;
      });
    });
    var inflow = {}, outflow = {};
    // منابع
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
    // مصارف: خرید مواد با پیش‌پرداخت و مهلت پرداخت تأمین‌کننده
    var pay = zeros(T);
    mrpRes.rows.forEach(function (r) {
      if (r.semi) return;
      var sup = r.supplier || {}, adv = n(sup.advancePct), days = sup.paymentDays !== undefined && sup.paymentDays !== null ? n(sup.paymentDays) : cfg.dpoDays;
      r.receipts.forEach(function (q, t) {
        if (!(q > 0)) return;
        var v = q * r.price[t];
        var rel = t - r.leadMonths;
        // خرید ماده کلیدی که پیش از افق سفارش شده: پیش‌پرداخت آن قبلاً انجام شده است؛ سفارش دیرهنگام MRP: پیش‌پرداخت فوری
        if (rel >= 0 || !r.key) pay[Math.max(0, rel)] += v * adv;
        shiftInto(pay, t, v * (1 - adv), days / 30);
      });
      // سفارش‌های در راه: باقی‌مانده مبلغ پس از ورود
      (r.scheduled || []).forEach(function (q, t) { if (q > 0) shiftInto(pay, t, q * (r.material.unitCost || 0) * (1 - adv), days / 30); });
    });
    outflow['پرداخت خرید مواد'] = pay;
    if (cfg.openingAP) {
      var ap = zeros(T), mAP = Math.max(1, Math.round(cfg.dpoDays / 30));
      for (var t1 = 0; t1 < Math.min(T, mAP); t1++) ap[t1] = cfg.openingAP / mAP;
      outflow['پرداخت بدهی‌های ابتدای دوره'] = ap;
    }
    if (sum(lp) || sum(li)) { outflow['بازپرداخت اصل تسهیلات'] = lp; outflow['سود تسهیلات'] = li; }
    // اقلام تعریف‌شده کاربر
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
      loans: loans, items: items
    };
  }

  /* ======================= اجرای کامل ======================= */
  function compute() {
    var key = S.version + '|' + JSON.stringify(S.settings());
    if (cache.key === key && cache.value) return cache.value;
    var cfg = settings();
    var cycle = A.ctx().cycle, periods = J.range(cycle, cfg.months);
    var cls = classes(cfg);
    var dem = demand(cfg, periods);
    var env = envelope(cfg, periods, dem, cls);
    var cap = capacity(cfg, periods, dem, cls);
    var mr = mrp(cfg, periods, cap, env);
    var cs = cash(cfg, periods, dem, cap, mr);
    var w = function (r) { return (r.product.unitWeightKg || 0) / 1000; };
    var out = {
      cfg: cfg, cycle: cycle, periods: periods, steps: steps(cfg.mode), classes: cls,
      demand: dem, envelope: env, capacity: cap, mrp: mr, cash: cs,
      kpi: {
        finalTons: dem.totals.final,
        approvedTons: sum(dem.rows.map(function (r) { return sum(r.approved) * w(r); })),
        feasibleTons: cap.feasibleTons,
        cutTons: env.cutTons || 0,
        capShortTons: sum(dem.rows.map(function (r) { return sum(r.capShort) * w(r); })),
        avgUtil: cap.plan.kpi.avgUtil, bottlenecks: cap.plan.kpi.bottlenecks,
        revenue: sum(cs.revenue), purchases: sum(mr.purchaseValue), minCash: cs.minBal, minCashMonth: periods[cs.minIdx], fundingNeed: cs.fundingNeed,
        lateOrders: mr.lateCount
      }
    };
    out.kpi.fillRate = out.kpi.finalTons > 0 ? out.kpi.feasibleTons / out.kpi.finalTons : 1;
    cache = { key: key, value: out };
    return out;
  }

  /** ثبت تقاضای تأییدشده (قابل تولید) به‌عنوان نسخه «تأییدشده» چرخه جاری */
  function approve() {
    var r = compute(), cycle = r.cycle;
    var keep = S.all('forecasts').filter(function (f) { return !(f.version === 'تأییدشده' && f.cycle === cycle); });
    var recs = [];
    r.demand.rows.forEach(function (row) {
      r.periods.forEach(function (per, t) {
        recs.push({ id: S.uid(), version: 'تأییدشده', cycle: cycle, period: per, productId: row.product.id, qty: Math.round(row.feasible[t]), method: 'چرخه IBP' });
      });
    });
    S.replaceAll('forecasts', keep.concat(recs));
    S.setMeta('icRequests', icRequests(r));
    S.setMeta('flowApproval', { cycle: cycle, at: new Date().toISOString(), tons: r.kpi.feasibleTons, finalTons: r.kpi.finalTons, by: IBP.server && IBP.server.user ? (IBP.server.user() || {}).name : null });
    return S.flush();
  }

  /* ======================= جریان‌های درون‌گروهی (زنجیره گندم و …) ======================= */
  /** نیاز این شرکت به کالای شرکت‌های دیگر گروه از MRP برنامه (کیلوگرم در هر ماه) — همان قالب ماژول موجودی */
  function icRequests(r) {
    var byCompany = {};
    r.mrp.rows.forEach(function (x) {
      var m = x.material, code = String(m.internalCompany || '').toUpperCase(), pc = m.internalProductCode;
      if (!code || !pc) return;
      var kg = ((byCompany[code] = byCompany[code] || {})[pc] = {});
      x.gross.forEach(function (q, t) { if (q > 0) kg[r.periods[t]] = (m.uom === 'تن' ? q * 1000 : q); });
    });
    return { cycle: r.cycle, at: new Date().toISOString(), source: 'چرخه IBP', byCompany: byCompany };
  }
  /**
   * شرکت تأمین‌کننده: نیاز شرکت‌های خریدار گروه به کالاهای این شرکت.
   * مبنا به ترتیب: نیاز منتشرشده خریدار (پس از تأیید برنامه) ← برنامه تأییدشده × BOM ← برنامه اجماعی × BOM
   */
  function fetchIcDemand() {
    var H = IBP.holding, me = String(S.settings().companyCode || (H.current() || {}).code || '').toUpperCase();
    var others = H.list().filter(function (c) { return String(c.code).toUpperCase() !== me; });
    return Promise.all(others.map(function (c) { return H.readCompany(c.code).catch(function () { return null; }); })).then(function (datas) {
      var byProduct = {}, sources = [];
      datas.forEach(function (d) {
        if (!d) return;
        var rec = d.records || {}, cyc = d.settings.cyclePeriod;
        var mats = (rec.materials || []).filter(function (m) { return String(m.internalCompany || '').toUpperCase() === me && m.internalProductCode; });
        if (!mats.length) return;
        var pub = d.meta && d.meta.icRequests, mine = pub && pub.cycle === cyc && pub.byCompany ? pub.byCompany[me] : null;
        var ver = (rec.forecasts || []).some(function (f) { return f.version === 'تأییدشده' && f.cycle === cyc; }) ? 'تأییدشده' : 'اجماعی';
        var plan = new Map();
        (rec.forecasts || []).forEach(function (f) { if (f.version === ver && f.cycle === cyc) plan.set(f.productId + '|' + f.period, (plan.get(f.productId + '|' + f.period) || 0) + (f.qty || 0)); });
        mats.forEach(function (m) {
          var target = S.byCode('products', m.internalProductCode);
          if (!target || !(target.unitWeightKg > 0)) return;
          var kg = {}, basis;
          if (mine && mine[m.internalProductCode]) { kg = mine[m.internalProductCode]; basis = 'نیاز منتشرشده (برنامه تأییدشده)'; }
          else {
            basis = 'برنامه ' + ver + ' × BOM';
            var periods = [];
            plan.forEach(function (_, k) { var per = +k.split('|')[1]; if (periods.indexOf(per) < 0) periods.push(per); });
            (rec.bom || []).filter(function (b) { return b.materialId === m.id; }).forEach(function (b) {
              periods.forEach(function (per) { kg[per] = (kg[per] || 0) + (plan.get(b.productId + '|' + per) || 0) * (b.qtyPer || 0) * (1 + (b.scrap || 0)) * (m.uom === 'تن' ? 1000 : 1); });
            });
          }
          var row = byProduct[target.id] = byProduct[target.id] || {};
          Object.keys(kg).forEach(function (per) { row[per] = (row[per] || 0) + Math.round(kg[per] / target.unitWeightKg); });
          sources.push({ company: d.company.code, companyName: d.company.name, material: m.name, product: target.code, basis: basis, cycle: cyc,
            tons: Object.keys(kg).reduce(function (a, k) { return a + kg[k]; }, 0) / 1000 });
        });
      });
      var horizon = J.range(A.ctx().cycle, 12);
      sources.forEach(function (x) {
        var t = byProduct[(S.byCode('products', x.product) || {}).id] || {}, p = S.byCode('products', x.product);
        x.tons = horizon.reduce(function (a, per) { return a + (t[per] || 0); }, 0) * ((p && p.unitWeightKg) || 1000) / 1000;
      });
      var out = { cycle: A.ctx().cycle, at: new Date().toISOString(), byProduct: byProduct, sources: sources };
      S.setMeta('icDemand', Object.keys(byProduct).length ? out : null);
      return out;
    });
  }
  /**
   * شرکت خریدار: برنامه ورود مواد کلیدی درون‌گروهی از برنامه شرکت تأمین‌کننده
   * (برنامه تأییدشده، وگرنه اجماعی، همان کالا) به واحد ماده این شرکت
   */
  function fetchIcSupply(materialIds) {
    var H = IBP.holding, cycle = A.ctx().cycle, periods = J.range(cycle, 12);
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
        var rec = d.records || {}, cyc = d.settings.cyclePeriod;
        var prod = (rec.products || []).filter(function (p) { return String(p.code) === String(m.internalProductCode); })[0];
        if (!prod) return;
        var ver = (rec.forecasts || []).some(function (f) { return f.version === 'تأییدشده' && f.cycle === cyc && f.productId === prod.id; }) ? 'تأییدشده' : 'اجماعی';
        var q = {};
        (rec.forecasts || []).forEach(function (f) { if (f.version === ver && f.cycle === cyc && f.productId === prod.id) q[f.period] = (q[f.period] || 0) + (f.qty || 0); });
        var kgPer = prod.unitWeightKg || 1000, conv = m.uom === 'تن' ? 1 / 1000 : m.uom === 'کیلوگرم' ? 1 : 1 / kgPer;
        purchases = purchases.filter(function (x) { return x.materialId !== m.id || periods.indexOf(x.period) < 0; });
        periods.forEach(function (per) {
          var v = (q[per] || 0) * kgPer * conv;
          if (v > 0) purchases.push({ id: S.uid(), materialId: m.id, period: per, qty: Math.round(v), unitPrice: null, status: ver === 'تأییدشده' ? 'قطعی' : 'برنامه‌ای' });
        });
        done.push({ material: m.name, company: d.company.name, basis: 'برنامه ' + ver + ' ' + d.company.name, tons: periods.reduce(function (a, per) { return a + (q[per] || 0) * kgPer / 1000; }, 0) });
      });
      S.replaceAll('materialPurchases', purchases);
      return done;
    });
  }

  /** وضعیت آماده بودن داده‌ها برای هر مرحله */
  function readiness() {
    var cfg = settings(), cycle = A.ctx().cycle;
    var months = A.periodsWithSales().filter(function (p) { return p < cycle; }).length;
    var stat = A.forecastMap('آماری', cycle).size;
    var keys = anchors(cfg);
    var purchases = S.all('materialPurchases').filter(function (x) { return keys.some(function (k) { return k.id === x.materialId; }); }).length;
    return [
      { id: 'products', label: 'محصولات', ok: S.count('products') > 0, value: S.count('products') },
      { id: 'sales', label: 'فروش گذشته (ماه)', ok: months >= 12, warn: months > 0 && months < 24, value: months },
      { id: 'stat', label: 'پیش‌بینی پایه', ok: stat > 0, value: stat },
      { id: 'bom', label: 'فهرست مواد (BOM)', ok: S.count('bom') > 0, value: S.count('bom') },
      { id: 'routings', label: 'مسیر تولید و ظرفیت خطوط', ok: S.count('routings') > 0 && S.count('resources') > 0, value: S.count('resources') },
      { id: 'keys', label: 'ماده کلیدی', ok: cfg.mode !== 'supply' || keys.length > 0, value: keys.length, hide: cfg.mode !== 'supply' },
      { id: 'purchases', label: 'برنامه ورود ماده کلیدی', ok: cfg.mode !== 'supply' || purchases > 0, value: purchases, hide: cfg.mode !== 'supply' },
      { id: 'cash', label: 'موجودی نقد و اقلام منابع و مصارف', ok: !!S.settings().openingCash || S.count('cashItems') > 0, value: S.count('cashItems') }
    ].filter(function (x) { return !x.hide; });
  }

  /** پیشنهاد برنامه ورود ماده کلیدی برای پوشش تقاضای نهایی (بدون محدودیت) */
  function suggestPurchases(materialId) {
    var cfg = settings(), cycle = A.ctx().cycle, periods = J.range(cycle, cfg.months);
    var cls = classes(cfg), dem = demand(cfg, periods);
    var env = envelope(Object.assign({}, cfg, { mode: 'supply' }), periods, dem, cls);
    var k = (env.keys || []).filter(function (x) { return x.material.id === materialId; })[0];
    if (!k) return [];
    // شبیه‌سازی ماه‌به‌ماه: هر وقت موجودی پس از مصرف از ذخیره اطمینان کمتر شود، کسری همان ماه وارد شود
    var stock = k.opening + k.onOrder;
    var lt = Math.max(0, Math.ceil(((k.material.leadTimeDays || 0) - 5) / 30));
    var moq = k.material.moq || 0;
    return periods.map(function (per, t) {
      var after = stock - k.req[t], q = 0;
      if (after < k.ss) {
        q = k.ss - after;
        if (moq > 0) q = Math.ceil(q / moq - 1e-9) * moq;
      }
      stock = after + q;
      return { period: per, qty: Math.round(q), late: t < lt && q > 0 };
    });
  }

  IBP.flow = {
    ROLE_ORDER: ROLE_ORDER, SL_DEFAULT: SL_DEFAULT, POLICIES: POLICIES, MODE_LABEL: MODE_LABEL,
    settings: settings, anchors: anchors, steps: steps, classes: classes, safetyStock: safetyStock, relError: relError,
    keyCoefficients: keyCoefficients, loanSchedule: loanSchedule, itemSeries: itemSeries, shiftInto: shiftInto,
    compute: compute, approve: approve, readiness: readiness, suggestPurchases: suggestPurchases,
    icRequests: icRequests, fetchIcDemand: fetchIcDemand, fetchIcSupply: fetchIcSupply,
    invalidate: function () { cache = { key: null, value: null }; }
  };
})(window.IBP = window.IBP || {});
