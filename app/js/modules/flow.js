/*
 * صفحه‌های چرخه ساده IBP (نسخه ۱): مسیر برنامه‌ریزی، ورود داده، و مراحل
 *   ماده کلیدی ← پیش‌بینی ← تقاضای نهایی ← ظرفیت ← مواد و ذخیره اطمینان ← جریان نقدینگی
 * ترتیب مراحل به حالت شرکت بستگی دارد (ماده‌محور: از ماده کلیدی شروع می‌شود؛ تقاضامحور: از پیش‌بینی).
 * همه اعداد از IBP.flow.compute() می‌آیند و با هر تغییر داده دوباره محاسبه می‌شوند.
 */
(function (IBP) {
  'use strict';

  var h = IBP.ui.h, icon = IBP.ui.icon, UI = IBP.ui, F = IBP.fmt, J = IBP.jalali, S = IBP.store, C = IBP.charts;

  /* ======================= ابزار نمایش ======================= */
  function sum(a) { var s = 0; (a || []).forEach(function (v) { s += v || 0; }); return s; }
  function tons(v) { return F.num(v, Math.abs(v) < 100 ? 1 : 0); }
  function bn(v) { return F.num((v || 0) / 1e9, Math.abs(v || 0) < 1e10 ? 1 : 0); }   // میلیارد ریال
  function w(p) { return (p.unitWeightKg || 0) / 1000; }
  function matTons(m, q) { return m.uom === 'کیلوگرم' ? q / 1000 : m.uom === 'تن' ? q : q; }
  function matUnit(m) { return m.uom === 'کیلوگرم' || m.uom === 'تن' ? 'تن' : (m.uom || ''); }
  function refresh() { IBP.flow.invalidate(); IBP.app.render(true); }
  function short(p) { return J.shortLabel(p); }
  function coName(code) { var c = IBP.holding.byCode(code); return c ? c.name : (IBP.templates.companyName(code) || code); }
  function hasIcProducts() { return S.all('products').some(function (p) { return p.intercompany && p.active !== false; }); }
  function pctBadge(v, good, warn, label) {
    var lv = v >= good ? 'good' : v >= warn ? 'warning' : 'critical';
    return UI.statusBadge(lv, label || F.pct(v, 0));
  }

  /** نوار مراحل بالای هر صفحه */
  function stepStrip(R, current) {
    var bar = h('nav.flow-strip', { 'aria-label': 'مراحل چرخه' });
    bar.appendChild(h('a.fs-item' + (current === 'home' ? '.on' : ''), { href: '#/home', html: icon('route', 16) + '<span>مسیر</span>' }));
    R.steps.forEach(function (s) {
      var st = stepStatus(R, s.id);
      bar.appendChild(h('a.fs-item' + (current === s.id ? '.on' : '') + '.lv-' + st.level, { href: '#/' + s.route, title: st.text },
        h('span.fs-n', F.num(s.no)), h('span.fs-t', s.title)));
    });
    return bar;
  }
  function stepNav(R, id) {
    var i = R.steps.map(function (s) { return s.id; }).indexOf(id);
    var prev = R.steps[i - 1], next = R.steps[i + 1];
    return h('div.flow-nav',
      prev ? h('a.btn', { href: '#/' + prev.route, html: icon('chevronRight', 16) + '<span>' + F.escape(prev.title) + '</span>' }) : h('a.btn', { href: '#/home', html: icon('chevronRight', 16) + '<span>مسیر برنامه‌ریزی</span>' }),
      h('div.spacer'),
      next ? h('a.btn.btn-primary', { href: '#/' + next.route, html: '<span>مرحله بعد: ' + F.escape(next.title) + '</span>' + icon('chevronLeft', 16) })
        : h('a.btn.btn-primary', { href: '#/home', html: '<span>بازگشت به مسیر و تأیید برنامه</span>' + icon('chevronLeft', 16) }));
  }
  function head(R, id, actions) {
    var s = R.steps.filter(function (x) { return x.id === id; })[0];
    return h('div',
      stepStrip(R, id),
      h('div.page-head',
        h('div', h('div.flow-kicker', 'مرحله ' + F.num(s.no) + ' از ' + F.num(R.steps.length) + ' · ' + IBP.flow.MODE_LABEL[R.cfg.mode]), h('h2', s.title), h('p', s.sub)),
        h('div.actions', actions || [])));
  }
  /** توضیح شفاف منطق محاسبه هر مرحله */
  function logic(title, lines) {
    var d = h('details.flow-logic');
    d.appendChild(h('summary', { html: icon('info', 15) + '<span>' + F.escape(title || 'منطق محاسبه این مرحله') + '</span>' }));
    d.appendChild(h('ol', lines.map(function (l) { return h('li', { html: l }); })));
    return d;
  }
  function kpiRow(items) {
    var row = h('div.kpis.k4');
    items.forEach(function (it) { row.appendChild(UI.kpi(it)); });
    return row;
  }
  /** جدول ساده با سرستون ماه‌ها */
  function monthTable(periods, rows, opts) {
    opts = opts || {};
    var t = h('table.data-table.plan-table.flow-table');
    var hr = h('tr', h('th.pt-name', opts.first || ''));
    (opts.pre || []).forEach(function (c) { hr.appendChild(h('th.num', c)); });
    periods.forEach(function (p) { hr.appendChild(h('th.num', short(p))); });
    if (opts.total !== false) hr.appendChild(h('th.num', opts.totalLabel || 'جمع'));
    t.appendChild(h('thead', hr));
    var tb = h('tbody');
    rows.forEach(function (r) {
      var tr = h('tr' + (r.cls ? '.' + r.cls : ''), h('td.pt-name', { html: r.labelHtml || F.escape(r.label) }));
      if (r.onClick) { tr.classList.add('clickable'); tr.addEventListener('click', r.onClick); }
      (r.pre || []).forEach(function (c) { tr.appendChild(h('td.num', { html: c })); });
      r.values.forEach(function (v, i) {
        var td = h('td.num.pt-cell', { html: v === null || v === undefined || v === '' ? '<span class="muted">—</span>' : (r.fmt || F.num)(v) });
        if (r.cellCls) { var c = r.cellCls(v, i); if (c) td.classList.add(c); }
        tr.appendChild(td);
      });
      if (opts.total !== false) tr.appendChild(h('td.num.pt-total', { html: r.total === null ? '' : (r.fmt || F.num)(r.total !== undefined ? r.total : sum(r.values)) }));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    return h('div.plan-wrap', t);
  }

  /* ======================= وضعیت هر مرحله ======================= */
  function stepStatus(R, id) {
    var k = R.kpi;
    switch (id) {
      case 'material': {
        var ks = R.envelope.keys || [];
        if (!ks.length) return { level: 'critical', text: 'ماده کلیدی تعریف نشده' };
        var cov = Math.min.apply(null, ks.map(function (x) { return x.coverage === null ? 9 : x.coverage; }));
        return cov >= 1 ? { level: 'good', text: 'پوشش ماده کلیدی ' + F.pct(cov, 0) } : { level: cov >= 0.9 ? 'warning' : 'critical', text: 'پوشش ماده کلیدی ' + F.pct(cov, 0) };
      }
      case 'forecast': return R.demand.hasStat ? { level: 'good', text: 'پیش‌بینی پایه آماده است' } : { level: 'critical', text: 'پیش‌بینی پایه اجرا نشده' };
      case 'demand': return k.cutTons > 0.5 ? { level: 'warning', text: tons(k.cutTons) + ' تن بیش از ماده کلیدی' } : { level: 'good', text: 'تقاضای نهایی ' + tons(k.finalTons) + ' تن' };
      case 'capacity': return k.capShortTons > 0.5 ? { level: 'critical', text: 'کسری ظرفیت ' + tons(k.capShortTons) + ' تن' } : k.bottlenecks ? { level: 'warning', text: F.num(k.bottlenecks) + ' خط×ماه با اضافه‌کاری' } : { level: 'good', text: 'قابل تولید' };
      case 'mrp': return R.mrp.shortKeys ? { level: 'critical', text: 'کسری ماده کلیدی' } : k.lateOrders ? { level: 'warning', text: F.num(k.lateOrders) + ' سفارش دیرکرد' } : { level: 'good', text: 'تأمین مواد به‌موقع' };
      case 'cash': return R.cash.minBal < 0 ? { level: 'critical', text: 'کسری نقدینگی' } : R.cash.deficitMonths ? { level: 'warning', text: 'زیر حداقل نقد در ' + F.num(R.cash.deficitMonths) + ' ماه' } : { level: 'good', text: 'نقدینگی کافی' };
    }
    return { level: 'neutral', text: '' };
  }

  /* ======================= مسیر برنامه‌ریزی (خانه) ======================= */
  function renderHome(root) {
    var R = IBP.flow.compute(), k = R.kpi, st = S.settings(), co = IBP.holding.current();
    var appr = S.meta('flowApproval');
    var approved = appr && appr.cycle === R.cycle;
    var keys = R.envelope.keys || [];
    root.appendChild(stepStrip(R, 'home'));
    var hero = h('section.hero.flow-hero',
      h('div',
        h('div.flow-kicker.light', IBP.flow.MODE_LABEL[R.cfg.mode] + (R.cfg.mode === 'supply' && keys.length ? ' · مبنا: ' + keys.map(function (x) { return x.material.name + (x.material.internalCompany ? ' (از ' + coName(x.material.internalCompany) + ')' : ''); }).join(' و ') : ' · از تقاضا به نیاز تولید و مواد')),
        h('h2', (co ? co.name : st.companyName) + ' — چرخه ' + J.label(R.cycle)),
        h('p', approved ? 'برنامه این چرخه' + (appr.no ? ' (نسخه ' + F.num(appr.no) + ')' : '') + ' در ' + J.isoToJalaliStr(appr.at.slice(0, 10)) + (appr.by ? ' توسط ' + appr.by : '') + ' تأیید شده است.' : 'مراحل را به ترتیب مرور کنید؛ در پایان برنامه قابل تأمین را تأیید کنید.'),
        h('div.hero-actions', { style: { marginTop: '14px' } },
          h('button.btn', { type: 'button', html: icon('check', 16) + '<span>' + (approved ? 'تأیید دوباره برنامه' : 'تأیید برنامه چرخه') + '</span>', onclick: function () {
            var reason = h('textarea', { rows: 2, placeholder: approved ? 'دلیل تأیید دوباره (مثلاً تغییر برنامه ورود گندم)' : 'توضیح (اختیاری)' });
            UI.modal({ title: 'تأیید برنامه ' + J.label(R.cycle), size: 'sm',
              body: h('div', h('p.confirm-text', 'تقاضای قابل تأمین (' + tons(k.feasibleTons) + ' تن) به‌عنوان نسخه ' + F.num(IBP.flow.approvalHistory(R.cycle).length + 1) + ' برنامه تأییدشده ثبت می‌شود و مبنای تولید، خرید، مالی و هلدینگ قرار می‌گیرد. نسخه‌های قبلی در سابقه می‌مانند.'),
                h('div.field', h('label', 'دلیل / توضیح'), reason)),
              actions: [{ label: 'انصراف' }, { label: 'تأیید برنامه', primary: true, onClick: function () {
                if (approved && !String(reason.value || '').trim()) { UI.toast('برای تأیید دوباره، دلیل را بنویسید', 'warning'); return false; }
                IBP.flow.approve(String(reason.value || '').trim()).then(function () { UI.toast('برنامه چرخه تأیید شد', 'success'); refresh(); });
              } }] });
          } }),
          UI.excelButton('خروجی کامل Excel', function () { return exportAll(R); }))),
      h('div.hero-stats',
        h('div.hero-stat', h('div.v', tons(k.finalTons)), h('div.l', 'تقاضای نهایی (تن)')),
        h('div.hero-stat', h('div.v', tons(k.feasibleTons)), h('div.l', 'قابل تأمین و تولید (تن) · ' + F.pct(k.fillRate, 0))),
        h('div.hero-stat', h('div.v', bn(k.revenue)), h('div.l', 'فروش ۱۲ ماه (میلیارد ریال)')),
        h('div.hero-stat', h('div.v', bn(k.minCash)), h('div.l', 'کمترین مانده نقد · ' + J.label(k.minCashMonth)))));
    root.appendChild(hero);

    // کارت هر مرحله
    var flowRow = h('div.flow-cards');
    R.steps.forEach(function (s) {
      var stt = stepStatus(R, s.id);
      flowRow.appendChild(h('a.card.flow-card.hoverable.lv-' + stt.level, { href: '#/' + s.route },
        h('div.fc-top', h('span.fc-n', F.num(s.no)), h('span.fc-ic', { html: icon(s.icon, 18) })),
        h('div.fc-t', s.title),
        h('div.fc-v', { html: stepFigure(R, s.id) }),
        h('div.fc-s', { html: UI.statusBadge(stt.level, stt.text) })));
    });
    root.appendChild(flowRow);

    var grid = h('div.dash-grid');
    root.appendChild(grid);
    // از تقاضا تا برنامه قابل تأمین
    var wf = UI.card({ title: 'از پیش‌بینی تا برنامه قابل تأمین', sub: 'تن، جمع ۱۲ ماه', icon: 'chart', span: 7 });
    var wfBox = h('div');
    wf.body.appendChild(wfBox);
    grid.appendChild(wf.el);
    var items = [{ label: 'پیش‌بینی', value: R.demand.totals.base, total: true }, { label: 'پروموشن', value: R.demand.totals.promo }];
    if (Math.abs(R.demand.totals.ic) > 0.5) items.push({ label: 'گروه', value: R.demand.totals.ic });
    items.push({ label: 'ذینفعان', value: R.demand.totals.stake }, { label: 'نهایی', value: k.finalTons, total: true });
    if (R.cfg.mode === 'supply') items.push({ label: 'کسری ماده', value: -k.cutTons });
    items.push({ label: 'کسری ظرفیت', value: -k.capShortTons }, { label: 'قابل تأمین', value: k.feasibleTons, total: true });
    setTimeout(function () { C.waterfall(wfBox, { items: items, format: function (v) { return F.num(v, 0); }, height: 270 }); }, 0);

    // تصمیمات موردنیاز
    var dec = UI.card({ title: 'تصمیمات موردنیاز', sub: 'موارد استثنا که در جلسه S&OP باید تصمیم بگیرید', icon: 'alert', span: 5 });
    var list = h('ul.alerts');
    decisions(R).forEach(function (d) {
      list.appendChild(h('li.alert-item',
        h('div.alert-icon.' + d.level, { html: icon(d.level === 'critical' ? 'critical' : d.level === 'good' ? 'good' : 'alert', 16) }),
        h('div', h('div.alert-text', d.text), h('div.alert-detail', d.detail)),
        d.route ? h('a.btn.btn-sm.btn-ghost', { href: '#/' + d.route }, 'بررسی') : null));
    });
    dec.body.appendChild(list);
    grid.appendChild(dec.el);

    // روند ماهانه
    var tr = UI.card({ title: 'تقاضا و برنامه قابل تأمین ماهانه', sub: 'تن', icon: 'trend', span: 8 });
    var trBox = h('div');
    tr.body.appendChild(trBox);
    grid.appendChild(tr.el);
    var feas = R.periods.map(function (_, t) { return sum(R.demand.rows.map(function (r) { return r.feasible[t] * w(r.product); })); });
    var base = R.periods.map(function (_, t) { return sum(R.demand.rows.map(function (r) { return r.base[t] * w(r.product); })); });
    setTimeout(function () {
      C.columns(trBox, { labels: R.periods.map(short), series: [{ name: 'تقاضای نهایی', values: R.demand.monthlyTons }, { name: 'قابل تأمین', values: feas }],
        lines: [{ name: 'پیش‌بینی پایه', values: base, dash: true }], format: function (v) { return F.num(v, 0); }, height: 260 });
    }, 0);

    // آمادگی داده
    var rd = UI.card({ title: 'آمادگی داده', sub: 'برای محاسبه دقیق، این داده‌ها باید کامل باشند', icon: 'database', span: 4, tools: [h('a.btn.btn-sm', { href: '#/flow-data', html: icon('upload', 14) + '<span>ورود داده</span>' })] });
    var cl = h('ul.check-list');
    IBP.flow.readiness().forEach(function (x) {
      cl.appendChild(h('li', { html: UI.statusBadge(x.ok ? (x.warn ? 'warning' : 'good') : 'critical', x.ok ? 'کامل' : 'ناقص') }, h('span', x.label), h('span.cl-detail', typeof x.value === 'string' ? x.value : F.num(x.value))));
    });
    rd.body.appendChild(cl);
    grid.appendChild(rd.el);

    // هشدارهای برنامه (تاریخ موجودی، محصول جدید، مانده ابتدای دوره، ظرفیت انبار، …)
    var warns = (R.warnings || []).filter(function (x) { return x.level !== 'info'; }).concat((R.warnings || []).filter(function (x) { return x.level === 'info'; }));
    if (warns.length) {
      var wc = UI.card({ title: 'هشدارهای داده و برنامه', sub: F.num(warns.length) + ' مورد', icon: 'alert', span: 6 });
      var wl = h('ul.alerts');
      warns.slice(0, 12).forEach(function (x) {
        wl.appendChild(h('li.alert-item', h('div.alert-icon.' + (x.level === 'critical' ? 'critical' : x.level === 'warning' ? 'warning' : 'info'), { html: icon(x.level === 'critical' ? 'critical' : 'alert', 16) }), h('div', h('div.alert-text', x.text))));
      });
      wc.body.appendChild(wl);
      grid.appendChild(wc.el);
    }
    // سابقه تأیید (نسخه‌ها و مقایسه)
    var hist = IBP.flow.approvalHistory(R.cycle);
    if (hist.length) {
      var hc = UI.card({ title: 'سابقه تأیید برنامه ' + J.label(R.cycle), sub: F.num(hist.length) + ' نسخه', icon: 'clock', span: 6, flush: true });
      var ht = h('table.data-table');
      ht.appendChild(h('thead', h('tr', ['نسخه', 'زمان', 'تأییدکننده', 'تن قابل تأمین', 'تغییر', 'دلیل'].map(function (c, i) { return h('th' + (i === 3 || i === 4 ? '.num' : ''), c); }))));
      var hb = h('tbody');
      hist.slice().reverse().forEach(function (x, i, arr) {
        var prev = arr[i + 1];
        var btn = prev ? h('a', { href: 'javascript:void(0)', onclick: function () {
          var d = IBP.flow.compareApprovals(prev, x);
          var t = h('table.data-table', h('thead', h('tr', h('th', 'محصول'), h('th.num', 'نسخه ' + F.num(prev.no)), h('th.num', 'نسخه ' + F.num(x.no)), h('th.num', 'تغییر (تن)'))),
            h('tbody', d.slice(0, 30).map(function (y) { return h('tr', h('td', y.product.name), h('td.num', tons(y.a)), h('td.num', tons(y.b)), h('td.num' + (y.diff < 0 ? '.neg' : ''), tons(y.diff))); })));
          UI.modal({ title: 'مقایسه نسخه ' + F.num(prev.no) + ' و ' + F.num(x.no), body: d.length ? h('div.table-wrap', t) : h('p', 'تفاوتی در برنامه محصولات نیست') });
        } }, tons(x.tons - prev.tons)) : '—';
        hb.appendChild(h('tr', h('td', F.num(x.no)), h('td', J.isoToJalaliStr(String(x.at).slice(0, 10))), h('td', x.by || '—'), h('td.num', tons(x.tons)), h('td.num', btn), h('td', x.reason || '')));
      });
      ht.appendChild(hb);
      hc.body.appendChild(h('div.table-wrap', ht));
      grid.appendChild(hc.el);
    }
  }

  function stepFigure(R, id) {
    var k = R.kpi;
    switch (id) {
      case 'material': {
        var ks = R.envelope.keys || [];
        if (!ks.length) return '—';
        var pot = sum(ks.map(function (x) { return x.potentialTons || 0; }));
        return '<b>' + tons(pot) + '</b> تن محصول از ماده کلیدی';
      }
      case 'forecast': return '<b>' + tons(R.demand.totals.base) + '</b> تن پیش‌بینی پایه';
      case 'demand': return '<b>' + tons(k.finalTons) + '</b> تن تقاضای نهایی';
      case 'capacity': return '<b>' + F.pct(k.avgUtil, 0) + '</b> بهره‌برداری خطوط';
      case 'mrp': return '<b>' + bn(k.purchases) + '</b> میلیارد ریال خرید';
      case 'cash': return '<b>' + bn(R.cash.closing[R.cash.closing.length - 1]) + '</b> میلیارد مانده پایان';
    }
    return '';
  }

  function decisions(R) {
    var out = [], k = R.kpi;
    (R.envelope.keys || []).forEach(function (x) {
      var shortM = x.short.map(function (v, t) { return v > 0 ? R.periods[t] : null; }).filter(Boolean);
      if (shortM.length) out.push({ level: 'critical', text: 'کمبود ' + x.material.name + ' در ' + F.num(shortM.length) + ' ماه', detail: 'نخستین ماه: ' + J.label(shortM[0]) + ' · ' + tons(matTons(x.material, sum(x.short))) + ' ' + matUnit(x.material) + ' کسری ← خرید بیشتر یا تخصیص به محصولات پرحاشیه', route: 'flow-material' });
      else if (x.surplus > 0 && x.coverage > 1.15) out.push({ level: 'info', text: 'مازاد ' + x.material.name, detail: tons(matTons(x.material, x.surplus)) + ' ' + matUnit(x.material) + ' بیش از نیاز ← فرصت فروش بیشتر یا کاهش خرید', route: 'flow-material' });
    });
    if (k.cutTons > 0.5) out.push({ level: 'warning', text: tons(k.cutTons) + ' تن از تقاضای نهایی با ماده کلیدی تأمین نمی‌شود', detail: 'اولویت تخصیص: ' + IBP.flow.POLICIES[R.cfg.policy], route: 'flow-demand' });
    if (k.capShortTons > 0.5) out.push({ level: 'critical', text: 'کسری ظرفیت ' + tons(k.capShortTons) + ' تن', detail: F.num(R.capacity.gaps.length) + ' مورد محصول×ماه ← شیفت اضافه، پیش‌ساخت یا برون‌سپاری', route: 'flow-capacity' });
    if (k.lateOrders) out.push({ level: 'warning', text: F.num(k.lateOrders) + ' ماده با سفارش دیرهنگام', detail: 'سفارش باید زودتر از زمان تأمین ثبت می‌شد ← خرید فوری یا جایگزین', route: 'flow-mrp' });
    if (R.cash.minBal < R.cash.minCash) out.push({ level: R.cash.minBal < 0 ? 'critical' : 'warning', text: 'نیاز به تأمین مالی ' + bn(R.cash.fundingNeed) + ' میلیارد ریال', detail: 'کمترین مانده در ' + J.label(R.periods[R.cash.minIdx]) + ' ← تسهیلات، تعویق خرید یا تسریع وصول', route: 'flow-cash' });
    if (hasIcProducts() && (!R.demand.icDemand || R.demand.icDemand.cycle !== R.cycle)) out.push({ level: 'warning', text: 'نیاز شرکت‌های گروه برای این چرخه دریافت نشده است', detail: 'کالاهای درون‌گروهی هنوز با پیش‌بینی آماری برنامه‌ریزی شده‌اند ← «دریافت نیاز شرکت‌های خریدار»', route: 'flow-demand' });
    (R.envelope.keys || []).forEach(function (x) {
      var m = x.material;
      if (m.internalCompany && sum(x.arrivals) < sum(x.req) * 0.97) out.push({ level: 'warning', text: 'تحویل ' + m.name + ' از ' + coName(m.internalCompany) + ' کمتر از نیاز است', detail: tons(matTons(m, sum(x.req) - sum(x.arrivals))) + ' ' + matUnit(m) + ' کمتر از نیاز ۱۲ ماه ← هماهنگی با ' + coName(m.internalCompany), route: 'flow-material' });
    });
    (R.capacity.bottlenecks || []).slice(0, 4).forEach(function (b) {
      var m = b.material, prods = Object.keys(b.products).length;
      out.push({ level: 'critical', text: 'گلوگاه ماده: ' + m.name + (b.key ? ' (کلیدی)' : b.ic ? ' (درون‌گروهی)' : ''),
        detail: 'تولید ' + F.num(prods) + ' محصول در ' + F.num(b.months.length) + ' ماه (از ' + J.label(R.periods[Math.min.apply(null, b.months)]) + ') محدود شد' + (!b.key && !b.ic ? ' · زودترین رسیدن سفارش جدید: ' + J.label(R.periods[Math.min(R.periods.length - 1, b.leadMonths)]) : '') + ' ← سفارش فوری، جایگزین یا تغییر اولویت', route: 'flow-capacity' });
    });
    ((R.coproducts && R.coproducts.byproducts) || []).forEach(function (b) {
      if (b.supplyTons > 0 && b.balance && Math.abs(sum(b.balance)) * w(b.product) > Math.max(1, b.supplyTons * 0.1)) {
        var bal = sum(b.balance) * w(b.product);
        out.push({ level: 'info', text: (bal > 0 ? 'مازاد ' : 'کسری ') + b.product.name + ' (محصول جانبی)', detail: tons(Math.abs(bal)) + ' تن ' + (bal > 0 ? 'بیش از تقاضا ← فروش یا انبار' : 'کمتر از تقاضا؛ خروجی جانبی تابع ورودی فرایند است'), route: 'flow-material' });
      }
    });
    if (!R.demand.hasStat) out.push({ level: 'critical', text: 'پیش‌بینی پایه اجرا نشده است', detail: 'فروش گذشته را وارد و پیش‌بینی را اجرا کنید', route: 'flow-forecast' });
    if (!out.length) out.push({ level: 'good', text: 'برنامه متوازن است', detail: 'تقاضا، مواد، ظرفیت و نقدینگی هم‌خوان هستند' });
    return out;
  }

  /* ======================= ماده کلیدی و تناژ ======================= */
  function renderMaterial(root) {
    var R = IBP.flow.compute(), env = R.envelope, st = S.settings();
    var policySel = h('select', { 'aria-label': 'اولویت تخصیص' });
    Object.keys(IBP.flow.POLICIES).forEach(function (k) { policySel.appendChild(h('option', { value: k }, IBP.flow.POLICIES[k])); });
    policySel.value = R.cfg.policy;
    policySel.addEventListener('change', function () { S.saveSettings({ allocPolicy: policySel.value }); refresh(); });
    if (R.cfg.mode !== 'supply') {
      root.appendChild(stepStrip(R, 'material'));
      root.appendChild(h('div.card', h('div.card-body', h('p', 'این شرکت «تقاضامحور» است: برنامه از تقاضای نهایی شروع می‌شود و نیاز مواد در مرحله MRP محاسبه می‌شود.'),
        h('a.btn', { href: '#/flow-data' }, 'تغییر نوع برنامه‌ریزی در صفحه ورود داده'))));
      return;
    }
    var icKeys = (R.envelope.keys || []).filter(function (x) { return x.material.internalCompany; });
    var icBtn = icKeys.length ? h('button.btn', { type: 'button', html: icon('share', 16) + '<span>دریافت برنامه تحویل از ' + icKeys.map(function (x) { return coName(x.material.internalCompany); }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(' و ') + '</span>' }) : null;
    if (icBtn) icBtn.addEventListener('click', function () {
      UI.busy(icBtn, function () {
        return IBP.flow.fetchIcSupply(icKeys.map(function (x) { return x.material.id; })).then(function (done) {
          if (!done.length) { UI.toast('برنامه تأمین‌کننده خوانده نشد (شرکت یا کالای متناظر پیدا نشد)', 'warning'); return; }
          UI.toast(done.map(function (d) { return d.material + ': ' + tons(d.tons) + ' تن از ' + d.basis; }).join(' · '), 'success');
          refresh();
        });
      });
    });
    root.appendChild(head(R, 'material', [icBtn, h('label.inline-field', h('span', 'اولویت تخصیص'), policySel)]));
    var K = env.keys || [];
    if (!K.length) {
      root.appendChild(h('div.card', h('div.card-body',
        h('p', 'هیچ ماده‌ای به‌عنوان «ماده کلیدی» علامت نخورده است. در داده‌های پایه، ماده مبنا (مثل ذرت یا گندم) را باز کنید و گزینه «ماده کلیدی» را فعال کنید.'),
        h('a.btn.btn-primary', { href: '#/masterdata/materials' }, 'رفتن به مواد اولیه'))));
      return;
    }
    var totPot = sum(K.map(function (x) { return x.potentialTons || 0; }));
    root.appendChild(kpiRow([
      { label: 'موجودی فعلی ماده کلیدی', icon: 'stack', value: sum(K.map(function (x) { return matTons(x.material, x.opening + x.onOrder); })), format: function (v) { return F.num(v, 0); }, unit: 'تن', foot: 'با سفارش در راه و نیمه‌ساخته' },
      { label: 'ورود برنامه‌ریزی‌شده ۱۲ ماه', icon: 'truck', value: sum(K.map(function (x) { return matTons(x.material, sum(x.arrivals)); })), format: function (v) { return F.num(v, 0); }, unit: 'تن' },
      { label: 'نیاز تقاضای نهایی', icon: 'target', value: sum(K.map(function (x) { return matTons(x.material, sum(x.req)); })), format: function (v) { return F.num(v, 0); }, unit: 'تن ماده', foot: pctBadge(Math.min.apply(null, K.map(function (x) { return x.coverage || 0; })), 1, 0.9, 'پوشش ' + F.pct(Math.min.apply(null, K.map(function (x) { return x.coverage || 0; })), 0)) },
      { label: 'سقف تناژ قابل تولید از ماده کلیدی', icon: 'factory', value: totPot, format: function (v) { return F.num(v, 0); }, unit: 'تن محصول', foot: 'تقاضای همین محصولات: ' + tons(sum(K.map(function (x) { return x.demandTons || 0; }))) + ' تن' }
    ]));
    root.appendChild(logic('منطق محاسبه ماده کلیدی و سقف تناژ', [
      'ماده قابل مصرف هر ماه = موجودی پایان ماه قبل + ورود همان ماه (برنامه خرید) − ذخیره اطمینان ماده کلیدی' + (R.cfg.reserveKeySS ? '' : ' (ذخیره اطمینان کنار گذاشته نمی‌شود)'),
      'ورود ماده کلیدی درون‌گروهی (مثل آرد از آرد زر و مهستان) را می‌توانید مستقیم از برنامه تأییدشده شرکت تأمین‌کننده بگیرید.',
      'نیاز هر محصول به ماده کلیدی از BOM: مقدار مصرف × (۱ + ضایعات)؛ برای مواد نیمه‌ساخته مثل آرد، ضریب تبدیل به ماده مبنا (مثلاً ۱٫۳۳ کیلو گندم برای هر کیلو آرد) ضرب می‌شود.',
      'نیاز تولید = تقاضای نهایی پس از مصرف موجودی کالای ساخته‌شده؛ اگر ماده کافی نباشد، به ترتیب «' + IBP.flow.POLICIES[R.cfg.policy] + '» تخصیص داده می‌شود.',
      'سقف تناژ = کل ماده قابل مصرف ۱۲ ماه ÷ مصرف ماده به ازای هر تن محصول (با ترکیب فعلی تقاضا).'
    ]));
    var grid = h('div.dash-grid');
    root.appendChild(grid);
    K.forEach(function (x) {
      var m = x.material, u = matUnit(m), cv = function (q) { return matTons(m, q); };
      var card = UI.card({ title: m.name, sub: (m.internalCompany ? 'تأمین از ' + coName(m.internalCompany) + ' (درون‌گروهی) · ' : '') + 'پوشش ' + F.pct(x.coverage || 0, 0) + ' · ذخیره اطمینان ' + tons(cv(x.ss)) + ' ' + u + ' · زمان تأمین ' + F.num(m.leadTimeDays || 0) + '±' + F.num(m.leadTimeStdDays || 0) + ' روز', icon: 'stack', span: 12,
        tools: [h('button.btn.btn-sm', { type: 'button', html: icon('wand', 14) + '<span>پیشنهاد برنامه خرید</span>', onclick: function () { suggestPlan(m, R); } }),
          h('button.btn.btn-sm.btn-primary', { type: 'button', html: icon('edit', 14) + '<span>ویرایش برنامه ورود</span>', onclick: function () { editPurchases(m, R); } })] });
      var chartBox = h('div');
      card.body.appendChild(chartBox);
      var ssLine = R.periods.map(function () { return cv(x.ss); });
      setTimeout(function () {
        C.columns(chartBox, { labels: R.periods.map(short), series: [{ name: 'ورود (' + u + ')', values: x.arrivals.map(cv) }, { name: 'نیاز تقاضا', values: x.req.map(cv) }],
          lines: [{ name: 'موجودی پایان ماه', values: x.closing.map(cv) }, { name: 'ذخیره اطمینان', values: ssLine, dash: true }], format: function (v) { return F.num(v, 0); }, height: 250 });
      }, 0);
      card.body.appendChild(monthTable(R.periods, [
        { label: 'موجودی و قابل مصرف ابتدای ماه', values: x.avail.map(function (v, t) { return cv(v - x.arrivals[t]); }), total: null },
        { label: 'ورود برنامه‌ریزی‌شده', values: x.arrivals.map(cv) },
        { label: 'نیاز تقاضای نهایی', values: x.req.map(cv) },
        { label: 'مصرف تخصیص‌یافته', values: x.used.map(cv) },
        { label: 'کسری', values: x.short.map(cv), cellCls: function (v) { return v > 0.05 ? 'st-short' : null; } },
        { label: 'موجودی پایان ماه', values: x.closing.map(cv), total: null, cellCls: function (v) { return v < cv(x.ss) ? 'st-ss' : null; } },
        { label: 'قیمت خرید (هزار ریال/' + (m.uom === 'کیلوگرم' ? 'کیلو' : m.uom) + ')', values: x.price.map(function (v) { return v / 1000; }), total: null }
      ].map(function (r) { r.fmt = r.fmt || function (v) { return F.num(v, Math.abs(v) < 10 ? 1 : 0); }; return r; }), { first: u }));
      grid.appendChild(card.el);
    });
    // سهم محصولات از ماده کلیدی
    var mix = UI.card({ title: 'مصرف ماده کلیدی و تناژ محصولات', sub: 'به ازای هر واحد محصول و جمع ۱۲ ماه', icon: 'layers', span: 12, flush: true });
    var t = h('table.data-table');
    t.appendChild(h('thead', h('tr', ['محصول', 'مصرف ماده برای هر تن محصول'].concat(K.map(function (x) { return x.material.name + ' (' + matUnit(x.material) + ')'; })).concat(['تقاضای نهایی (تن)', 'تخصیص‌یافته (تن)', 'کسری (تن)', 'حاشیه هر کیلو ماده (ریال)']).map(function (c, i) { return h('th' + (i ? '.num' : ''), c); }))));
    var tb = h('tbody');
    R.demand.rows.filter(function (r) { return Object.keys(r.keyCoef || {}).length; }).sort(function (a, b) { return sum(b.final) * w(b.product) - sum(a.final) * w(a.product); }).forEach(function (r) {
      var kgPerTon = w(r.product) > 0 ? sum(Object.keys(r.keyCoef).map(function (k2) { return r.keyCoef[k2]; })) / w(r.product) : 0;
      tb.appendChild(h('tr',
        h('td', r.product.name),
        h('td.num', F.num(kgPerTon / 1000, 2) + ' تن'),
        K.map(function (x) { return h('td.num', F.num(matTons(x.material, sum(r.prodNeed.map(function (q) { return q * (r.keyCoef[x.material.id] || 0); }))), 0)); }),
        h('td.num', tons(sum(r.final) * w(r.product))),
        h('td.num', tons(sum(r.approved) * w(r.product))),
        h('td.num', { html: sum(r.cut) > 0 ? '<span class="neg">' + tons(sum(r.cut) * w(r.product)) + '</span>' : '—' }),
        h('td.num', r.priorityScore !== undefined && isFinite(r.priorityScore) ? F.num(r.priorityScore, 0) : '—')));
    });
    t.appendChild(tb);
    mix.body.appendChild(h('div.table-wrap', t));
    grid.appendChild(mix.el);
    // هم‌محصولی: خروجی‌های هر فرایند از جدول بازدهی و موازنه جرم
    var cp = R.coproducts;
    if (cp && cp.processes && cp.processes.length) {
      var cc = UI.card({ title: 'خروجی فرایند و محصولات جانبی', sub: 'خروجی = ورودی فرایند × سهم بازدهی؛ مجموع سهم‌ها ۱۰۰٪ (با افت)', icon: 'stack', span: 12, flush: true });
      var ct = h('table.data-table');
      ct.appendChild(h('thead', h('tr', ['فرایند', 'ورودی (تن)', 'خروجی', 'نوع', 'تولید ۱۲ ماه (تن)', 'تقاضا (تن)', 'مازاد/کسری (تن)'].map(function (c, i) { return h('th' + (i === 1 || i >= 4 ? '.num' : ''), c); }))));
      var cb = h('tbody'), byB = {};
      (cp.byproducts || []).forEach(function (b) { byB[b.product.id] = b; });
      cp.processes.forEach(function (pr) {
        var inT = sum(pr.inputKg || []) / 1000;
        pr.outputs.forEach(function (o, i) {
          var b = byB[o.productId];
          cb.appendChild(h('tr', h('td', i === 0 ? (pr.name || '') + (pr.recipe ? ' · ' + pr.recipe : '') : ''), h('td.num', i === 0 ? tons(inT) : ''), h('td', o.product ? o.product.name : ''), h('td', o.kind === 'main' || o.kind === 'اصلی' ? 'اصلی' : 'جانبی'),
            h('td.num', tons(sum(o.qty) / 1000)), h('td.num', b ? tons(b.demandTons) : '—'), h('td.num' + (b && sum(b.balance) < 0 ? '.neg' : ''), b ? tons(b.supplyTons - b.demandTons) : '—')));
        });
        if (pr.loss) cb.appendChild(h('tr', h('td', ''), h('td', ''), h('td', 'افت'), h('td', ''), h('td.num', tons(sum(pr.loss) / 1000)), h('td', ''), h('td', '')));
      });
      ct.appendChild(cb);
      cc.body.appendChild(h('div.table-wrap', ct));
      if (cp.errors && cp.errors.length) cc.body.appendChild(h('div.card-body', { html: cp.errors.map(function (e) { return UI.statusBadge('critical', e.text); }).join(' ') }));
      root.appendChild(h('div.dash-grid', cc.el));
    }
    root.appendChild(stepNav(R, 'material'));
  }

  function purchaseRows(m) { return S.all('materialPurchases').filter(function (x) { return x.materialId === m.id; }); }
  function editPurchases(m, R, preset) {
    var conv = m.uom === 'کیلوگرم' ? 1000 : 1, u = matUnit(m);
    var cur = {};
    purchaseRows(m).forEach(function (x) { cur[x.period] = x; });
    var rows = R.periods.map(function (per) {
      var x = cur[per] || {};
      var q = preset && preset[per] !== undefined ? preset[per] : (x.qty || 0);
      return { per: per, qty: h('input.cell-input', { type: 'text', inputmode: 'decimal', value: String(Math.round(q / conv * 10) / 10) }),
        price: h('input.cell-input', { type: 'text', inputmode: 'decimal', value: x.unitPrice ? String(x.unitPrice) : '' }),
        status: (function () { var s = h('select'); ['برنامه‌ای', 'سفارش‌شده', 'قطعی'].forEach(function (o) { s.appendChild(h('option', { value: o }, o)); }); s.value = x.status || 'برنامه‌ای'; return s; })() };
    });
    var t = h('table.data-table');
    t.appendChild(h('thead', h('tr', h('th', 'ماه ورود'), h('th', 'مقدار (' + u + ')'), h('th', 'قیمت خرید واحد (ریال)'), h('th', 'وضعیت'))));
    var tb = h('tbody');
    rows.forEach(function (r) { tb.appendChild(h('tr', h('td', J.label(r.per)), h('td', r.qty), h('td', r.price), h('td', r.status))); });
    t.appendChild(tb);
    UI.modal({ title: 'برنامه ورود ' + m.name, size: 'lg', body: h('div', h('p.muted', 'مقدار را به ' + u + ' وارد کنید؛ قیمت خالی یعنی قیمت پایه ماده (' + F.num(m.unitCost) + ' ریال).'), h('div.table-wrap', t)),
      actions: [{ label: 'انصراف' }, { label: 'ذخیره', primary: true, onClick: function () {
        var keep = S.all('materialPurchases').filter(function (x) { return x.materialId !== m.id || R.periods.indexOf(x.period) < 0; });
        var recs = [];
        rows.forEach(function (r) {
          var q = F.parseNumber(r.qty.value) || 0, pr = F.parseNumber(r.price.value);
          if (q > 0) recs.push({ id: (cur[r.per] && cur[r.per].id) || S.uid(), materialId: m.id, period: r.per, qty: Math.round(q * conv), unitPrice: pr > 0 ? pr : null, status: r.status.value });
        });
        S.replaceAll('materialPurchases', keep.concat(recs));
        UI.toast('برنامه ورود ' + m.name + ' ذخیره شد', 'success');
        refresh();
      } }] });
  }
  function suggestPlan(m, R) {
    var sug = IBP.flow.suggestPurchases(m.id), preset = {};
    sug.forEach(function (x) { preset[x.period] = x.qty; });
    var late = sug.filter(function (x) { return x.late; }).length;
    if (late) UI.toast(F.num(late) + ' ماه اول کمتر از زمان تأمین فاصله دارد؛ خرید فوری لازم است', 'warning');
    editPurchases(m, R, preset);
  }

  /* ======================= پیش‌بینی تقاضا ======================= */
  var fcSel = null;
  function renderForecast(root) {
    var R = IBP.flow.compute(), run = S.meta('statRun');
    var runBtn = h('button.btn.btn-primary', { type: 'button', html: icon('play', 16) + '<span>اجرای پیش‌بینی (بک‌تست و انتخاب روش)</span>' });
    runBtn.addEventListener('click', function () {
      UI.busy(runBtn, function () {
        UI.toast('در حال اجرای بک‌تست روش‌ها برای همه محصولات…', 'info');
        return IBP.forecast.run({ horizon: Math.max(12, S.settings().horizonMonths || 18) }).then(function (r) { UI.toast('پیش‌بینی پایه با ' + (r.engine === 'python' ? 'موتور پایتون' : 'موتور داخلی') + ' اجرا شد', 'success'); refresh(); });
      });
    });
    root.appendChild(head(R, 'forecast', [h('a.btn', { href: '#/flow-data', html: icon('excel', 16) + '<span>قالب فروش گذشته</span>' }), runBtn]));
    var rows = R.demand.rows;
    var prods = run && run.cycle === R.cycle && run.products ? run.products : {};
    var wm = 0, wa = 0, methods = {};
    rows.forEach(function (r) {
      var x = prods[r.product.id]; if (!x) return;
      var mt = x.metrics && x.metrics[x.method], v = sum(r.base);
      if (mt && mt.wmape !== null && mt.wmape !== undefined) { wm += mt.wmape * v; wa += v; }
      methods[x.label] = (methods[x.label] || 0) + 1;
    });
    var topM = Object.keys(methods).sort(function (a, b) { return methods[b] - methods[a]; });
    var hist = J.range(J.addMonths(R.cycle, -24), 24), si = IBP.analytics.salesIndex();
    var histT = hist.map(function (per) { var m = si.get(per), s = 0; if (m) rows.forEach(function (r) { var v = m.get(r.product.id); if (v) s += v.qty * w(r.product); }); return s; });
    root.appendChild(kpiRow([
      { label: 'محصولات پیش‌بینی‌شده', icon: 'box', value: rows.filter(function (r) { return sum(r.base) > 0; }).length, format: F.num, foot: run && run.cycle === R.cycle ? 'آخرین اجرا: ' + J.isoToJalaliStr(run.at.slice(0, 10)) : 'پیش‌بینی ذخیره‌شده' },
      { label: 'خطای بک‌تست (WMAPE وزنی)', icon: 'target', value: wa ? wm / wa : null, format: function (v) { return F.pct(v, 1); }, text: wa ? undefined : '—', foot: wa ? 'دقت ' + F.pct(1 - wm / wa, 0) : 'پس از اجرای پیش‌بینی' },
      { label: 'روش پرتکرار', icon: 'sparkles', text: topM[0] || '—', foot: topM.length ? F.num(topM.length) + ' روش مختلف انتخاب شده' : '' },
      { label: 'پیش‌بینی پایه ۱۲ ماه', icon: 'trend', value: R.demand.totals.base, format: function (v) { return F.num(v, 0); }, unit: 'تن', foot: '۱۲ ماه قبل: ' + tons(sum(histT.slice(12))) + ' تن' }
    ]));
    root.appendChild(logic('منطق پیش‌بینی پایه (Zero forecast)', [
      'ورودی: فروش ماهانه گذشته هر محصول (از قالب Excel فروش گذشته). اثر رمضان، محرم و کمپین‌های گذشته از سری حذف می‌شود.',
      'هر روش (ساده، فصلی، میانگین متحرک، هموارسازی نمایی، هولت-وینترز، تتا، رگرسیون فصل و مناسبت، کراستون و …) روی ۱۲ ماه آخر به‌صورت چرخشی آزموده می‌شود: از هر ماه، فقط با داده تا همان ماه، ۳ ماه بعد پیش‌بینی و با فروش واقعی مقایسه می‌شود.',
      'روشی که کمترین خطا (WMAPE = Σ|پیش‌بینی − واقعی| ÷ Σ واقعی) را دارد انتخاب می‌شود؛ ترکیب سه روش برتر هم رقابت می‌کند.',
      'پیش‌بینی ۱۲ ماه آینده با روش منتخب ساخته و اثر مناسبت‌های آینده دوباره اعمال می‌شود. بازه ۸۰٪ از خطای بک‌تست همان روش است.'
    ]));
    var grid = h('div.dash-grid');
    root.appendChild(grid);
    var tc = UI.card({ title: 'فروش گذشته و پیش‌بینی پایه', sub: 'تن، همه محصولات', icon: 'trend', span: 12 });
    var tb = h('div');
    tc.body.appendChild(tb);
    grid.appendChild(tc.el);
    var lab = hist.concat(R.periods).map(short);
    var fut = R.periods.map(function (_, t) { return sum(rows.map(function (r) { return r.base[t] * w(r.product); })); });
    setTimeout(function () {
      C.line(tb, { labels: lab, series: [{ name: 'فروش واقعی', values: histT.concat(R.periods.map(function () { return null; })), area: true },
        { name: 'پیش‌بینی پایه', values: hist.map(function (_, i) { return i === hist.length - 1 ? histT[i] : null; }).concat(fut), dash: true, endDot: true }],
        markIndex: hist.length, markLabel: 'شروع چرخه', format: function (v) { return F.num(v, 0); }, height: 280 });
    }, 0);

    var list = UI.card({ title: 'روش منتخب و خطای هر محصول', sub: 'روی محصول کلیک کنید تا جزئیات بک‌تست را ببینید', icon: 'list', span: 7, flush: true });
    var detail = UI.card({ title: 'جزئیات محصول', icon: 'chart', span: 5 });
    var t = h('table.data-table');
    t.appendChild(h('thead', h('tr', ['محصول', 'روش منتخب', 'WMAPE', 'سوگیری', 'پیش‌بینی ۱۲ ماه', 'تن'].map(function (c, i) { return h('th' + (i >= 2 ? '.num' : ''), c); }))));
    var body = h('tbody');
    var sorted = rows.slice().sort(function (a, b) { return sum(b.base) * w(b.product) - sum(a.base) * w(a.product); });
    if (!fcSel && sorted[0]) fcSel = sorted[0].product.id;
    sorted.forEach(function (r) {
      var x = prods[r.product.id] || {}, mt = x.metrics && x.metrics[x.method] || {};
      var tr = h('tr.clickable' + (fcSel === r.product.id ? '.sel' : ''),
        h('td', h('div', r.product.name), h('div.cell-sub', r.product.code)),
        h('td', x.label || h('span.muted', 'ذخیره‌شده')),
        h('td.num', mt.wmape !== undefined && mt.wmape !== null ? F.pct(mt.wmape, 0) : '—'),
        h('td.num', mt.bias !== undefined && mt.bias !== null ? F.signedPct(mt.bias) : '—'),
        h('td.num', F.num(sum(r.base))),
        h('td.num', tons(sum(r.base) * w(r.product))));
      tr.addEventListener('click', function () { fcSel = r.product.id; body.querySelectorAll('tr').forEach(function (x2) { x2.classList.remove('sel'); }); tr.classList.add('sel'); drawDetail(); });
      body.appendChild(tr);
    });
    t.appendChild(body);
    list.body.appendChild(h('div.plan-wrap', t));
    grid.appendChild(list.el);
    grid.appendChild(detail.el);
    function drawDetail() {
      detail.body.textContent = '';
      var r = rows.filter(function (x) { return x.product.id === fcSel; })[0];
      if (!r) return;
      var x = prods[r.product.id] || {};
      detail.head.querySelector('.card-title').firstChild.textContent = r.product.name;
      var hq = hist.map(function (per) { var m = si.get(per), v = m && m.get(r.product.id); return v ? v.qty : 0; });
      var bt = x.backtest, btSer = hist.map(function () { return null; });
      if (bt && bt.fc && bt.fc[x.method]) bt.periods.forEach(function (per, i) { var idx = hist.indexOf(per); if (idx >= 0) btSer[idx] = bt.fc[x.method][i]; });
      var box = h('div');
      detail.body.appendChild(box);
      detail.body.appendChild(h('div.cell-sub', { style: { marginTop: '8px' } }, (x.label ? 'روش منتخب: ' + x.label : 'پیش‌بینی ذخیره‌شده (برای بک‌تست، پیش‌بینی را اجرا کنید)') + ' · واحد: ' + (r.product.uom || '')));
      if (x.scores) {
        var sc = Object.keys(x.scores).filter(function (k2) { return x.scores[k2] !== null; }).sort(function (a, b) { return x.scores[a] - x.scores[b]; }).slice(0, 6);
        var tt = h('table.data-table', { style: { marginTop: '8px' } }, h('thead', h('tr', h('th', 'رقابت روش‌ها'), h('th.num', 'خطا'))),
          h('tbody', sc.map(function (k2) { return h('tr' + (k2 === x.method ? '.sel' : ''), h('td', IBP.forecast.METHODS[k2] || k2), h('td.num', F.pct(x.scores[k2], 1))); })));
        detail.body.appendChild(tt);
      }
      setTimeout(function () {
        C.line(box, { labels: lab, series: [
          { name: 'فروش واقعی', values: hq.concat(R.periods.map(function () { return null; })) },
          { name: 'بک‌تست (یک ماه جلوتر)', values: btSer.concat(R.periods.map(function () { return null; })), dash: true },
          { name: 'پیش‌بینی پایه', values: hist.map(function () { return null; }).concat(r.base), endDot: true },
          { name: 'حد بالا ۸۰٪', values: hist.map(function () { return null; }).concat(r.hi.map(function (v) { return v === undefined ? null : v; })), dash: true, noLabels: true },
          { name: 'حد پایین ۸۰٪', values: hist.map(function () { return null; }).concat(r.lo.map(function (v) { return v === undefined ? null : v; })), dash: true, noLabels: true }],
          markIndex: hist.length, format: function (v) { return F.num(v, 0); }, height: 240, dataLabels: false });
      }, 0);
    }
    drawDetail();
    root.appendChild(stepNav(R, 'forecast'));
  }

  /* ======================= تقاضای نهایی ======================= */
  var demUnit = 'tons';
  function renderDemand(root) {
    var R = IBP.flow.compute(), D = R.demand, k = R.kpi, supply = R.cfg.mode === 'supply';
    var seg = h('div.seg');
    [['tons', 'تن'], ['qty', 'واحد محصول']].forEach(function (u) { seg.appendChild(h('button' + (demUnit === u[0] ? '.on' : ''), { type: 'button', onclick: function () { demUnit = u[0]; IBP.app.render(true); } }, u[1])); });
    root.appendChild(head(R, 'demand', [seg]));
    root.appendChild(kpiRow([
      { label: 'پیش‌بینی پایه', icon: 'trend', value: D.totals.base, format: function (v) { return F.num(v, 0); }, unit: 'تن' },
      { label: 'اثر پروموشن و طرح فروش', icon: 'sparkles', value: D.totals.promo, format: function (v) { return (v >= 0 ? '+' : '') + F.num(v, 0); }, unit: 'تن', foot: F.num(D.promos.length) + ' طرح فعال' },
      { label: 'اثر نظر ذینفعان', icon: 'users', value: D.totals.stake, format: function (v) { return (v >= 0 ? '+' : '') + F.num(v, 0); }, unit: 'تن', foot: D.roles.join('، ') || 'بدون نظر' },
      supply ? { label: 'قابل تأمین با ماده کلیدی', icon: 'stack', value: k.approvedTons, format: function (v) { return F.num(v, 0); }, unit: 'تن', foot: k.cutTons > 0.5 ? '<span class="neg">' + tons(k.cutTons) + ' تن کسری</span>' : 'بدون کسری' }
        : { label: 'تقاضای نهایی', icon: 'target', value: D.totals.final, format: function (v) { return F.num(v, 0); }, unit: 'تن' }
    ]));
    root.appendChild(logic('منطق تقاضای نهایی', [
      'تقاضای نهایی = پیش‌بینی پایه × Π(۱ + اثر پروموشن‌ها و طرح‌های فعال آن ماه) و سپس نظر ذینفعان به ترتیب: ' + IBP.flow.ROLE_ORDER.join(' ← ') + '.',
      'کالاهای درون‌گروهی (مثل آرد برای زرماکارون): نیاز اعلام‌شده شرکت خریدار — از برنامه تأییدشده آن × BOM — جای پیش‌بینی آماری همان کالا را می‌گیرد.',
      'نظر ذینفع «درصد تغییر» مقدار فعلی را درصدی تغییر می‌دهد؛ «مقدار ماهانه» عدد نهایی آن محصول/خانواده/شرکت را جایگزین می‌کند (در سطح خانواده یا شرکت به نسبت فعلی بین محصولات پخش می‌شود).',
      supply ? 'سپس تقاضای نهایی با ماده کلیدی در دسترس مقایسه و به ترتیب «' + IBP.flow.POLICIES[R.cfg.policy] + '» تخصیص داده می‌شود؛ باقی‌مانده «کسری ماده» است.' : 'تقاضای نهایی مستقیماً مبنای ظرفیت‌سنجی و MRP است.'
    ]));
    var grid = h('div.dash-grid');
    root.appendChild(grid);
    var wf = UI.card({ title: 'پل تقاضا', sub: 'تن، ۱۲ ماه', icon: 'chart', span: 6 });
    var wfb = h('div');
    wf.body.appendChild(wfb);
    grid.appendChild(wf.el);
    var items = [{ label: 'پایه', value: D.totals.base, total: true }, { label: 'پروموشن', value: D.totals.promo }];
    if (Math.abs(D.totals.ic) > 0.5) items.push({ label: 'گروه', value: D.totals.ic });
    D.roles.forEach(function (rl) { items.push({ label: rl, value: D.roleTons[rl] || 0 }); });
    items.push({ label: 'نهایی', value: D.totals.final, total: true });
    if (supply) items.push({ label: 'کسری ماده', value: -k.cutTons }, { label: 'قابل تأمین', value: k.approvedTons, total: true });
    setTimeout(function () { C.waterfall(wfb, { items: items, format: function (v) { return F.num(v, 0); }, height: 260 }); }, 0);
    var mc = UI.card({ title: 'روند ماهانه', sub: 'تن', icon: 'trend', span: 6 });
    var mcb = h('div');
    mc.body.appendChild(mcb);
    grid.appendChild(mc.el);
    var monthT = function (key) { return R.periods.map(function (_, t) { return sum(D.rows.map(function (r) { return (r[key] ? r[key][t] : 0) * w(r.product); })); }); };
    setTimeout(function () {
      var series = [{ name: 'پیش‌بینی پایه', values: monthT('base'), dash: true }, { name: 'تقاضای نهایی', values: monthT('final') }];
      if (supply) series.push({ name: 'قابل تأمین با ماده', values: monthT('approved'), area: true });
      C.line(mcb, { labels: R.periods.map(short), series: series, format: function (v) { return F.num(v, 0); }, height: 260 });
    }, 0);

    // نیاز شرکت‌های خریدار گروه (این شرکت تأمین‌کننده است)
    if (hasIcProducts()) grid.appendChild(icDemandCard(R));
    // پروموشن‌ها و طرح‌های فروش
    grid.appendChild(listCard('promotions', 'پروموشن‌ها و طرح‌های فروش', 'sparkles', 6, S.all('promotions'), function (x) {
      return [x.name, scopeLabel(x), J.shortLabel(x.startPeriod) + ' تا ' + J.shortLabel(x.endPeriod), F.signedPct(x.uplift || 0), x.priceEffect ? F.signedPct(x.priceEffect) : '—'];
    }, ['عنوان', 'دامنه', 'دوره', 'اثر تقاضا', 'اثر قیمت'], { startPeriod: R.cycle, endPeriod: J.addMonths(R.cycle, 2), uplift: 0.1, kind: 'پروموشن', active: true }));
    grid.appendChild(listCard('demandInputs', 'نظر ذینفعان', 'users', 6, S.all('demandInputs').slice().sort(function (a, b) { return IBP.flow.ROLE_ORDER.indexOf(a.role) - IBP.flow.ROLE_ORDER.indexOf(b.role); }), function (x) {
      return [x.role, scopeLabel(x), J.shortLabel(x.startPeriod) + ' تا ' + J.shortLabel(x.endPeriod), x.method === 'درصد تغییر' ? F.signedPct(x.value || 0) : F.num(x.value || 0) + ' در ماه', x.reason || ''];
    }, ['ذینفع', 'دامنه', 'دوره', 'نظر', 'دلیل'], { role: 'مدیرعامل', startPeriod: R.cycle, endPeriod: J.addMonths(R.cycle, 11), method: 'درصد تغییر', value: 0, active: true }));

    // جدول محصولات
    var cv = function (r, v) { return demUnit === 'tons' ? v * w(r.product) : v; };
    var fmt = demUnit === 'tons' ? function (v) { return F.num(v, Math.abs(v) < 10 ? 1 : 0); } : F.num;
    var tbl = UI.card({ title: 'تقاضای نهایی محصولات', sub: (demUnit === 'tons' ? 'تن' : 'واحد محصول') + ' — ماه‌به‌ماه', icon: 'table', span: 12, flush: true,
      exportFn: function () { return exportDemand(R); } });
    var rowsOut = [];
    var totals = function (key) { return R.periods.map(function (_, t) { return sum(D.rows.map(function (r) { return cv(r, r[key][t]); })); }); };
    rowsOut.push({ label: 'جمع تقاضای نهایی', values: totals('final'), cls: 'pt-d0', fmt: fmt });
    if (supply) rowsOut.push({ label: 'جمع قابل تأمین با ماده', values: totals('approved'), cls: 'pt-d1', fmt: fmt });
    D.rows.slice().sort(function (a, b) { return sum(b.final) * w(b.product) - sum(a.final) * w(a.product); }).forEach(function (r) {
      var cut = sum(r.cut);
      rowsOut.push({ labelHtml: F.escape(r.product.name) + '<div class="cell-sub">پایه ' + fmt(cv(r, sum(r.base))) + ' · پروموشن ' + fmt(cv(r, sum(r.promo))) + (r.icSource ? ' · شرکت‌های گروه ' + fmt(cv(r, sum(r.ic))) : '') + ' · ذینفعان ' + fmt(cv(r, sum(r.stake))) + (cut > 0 ? ' · <span class="neg">کسری ماده ' + fmt(cv(r, cut)) + '</span>' : '') + '</div>',
        values: r.final.map(function (v) { return cv(r, v); }), fmt: fmt,
        cellCls: function (v, t) { return r.cut[t] > 0 ? 'st-short' : null; } });
    });
    tbl.body.appendChild(monthTable(R.periods, rowsOut, { first: 'محصول' }));
    grid.appendChild(tbl.el);
    root.appendChild(stepNav(R, 'demand'));
  }
  function icDemandCard(R) {
    var D = R.demand, icd = D.icDemand;
    var btn = h('button.btn.btn-sm.btn-primary', { type: 'button', html: icon('share', 14) + '<span>دریافت نیاز شرکت‌های خریدار</span>' });
    btn.addEventListener('click', function () {
      UI.busy(btn, function () {
        return IBP.flow.fetchIcDemand().then(function (d) {
          UI.toast(d.sources.length ? 'نیاز ' + d.sources.map(function (x) { return x.companyName; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(' و ') + ' دریافت شد' : 'هیچ شرکتی از این شرکت کالا دریافت نمی‌کند', d.sources.length ? 'success' : 'warning');
          refresh();
        });
      });
    });
    var c = UI.card({ title: 'نیاز شرکت‌های گروه (کالاهای درون‌گروهی)', sub: icd ? 'دریافت‌شده در ' + J.isoToJalaliStr(icd.at.slice(0, 10)) + (icd.cycle !== R.cycle ? ' — مربوط به چرخه قبل؛ دوباره دریافت کنید' : '') : 'هنوز دریافت نشده؛ کالاهای درون‌گروهی با پیش‌بینی آماری حساب می‌شوند', icon: 'share', span: 12, flush: true, tools: [btn] });
    var t = h('table.data-table');
    t.appendChild(h('thead', h('tr', ['کالا', 'شرکت خریدار', 'مبنا', 'پیش‌بینی آماری (تن)', 'نیاز شرکت‌های گروه (تن)', 'تقاضای نهایی (تن)'].map(function (x, i) { return h('th' + (i >= 3 ? '.num' : ''), x); }))));
    var tb = h('tbody');
    D.rows.filter(function (r) { return r.product.intercompany; }).forEach(function (r) {
      var src = icd ? icd.sources.filter(function (x) { return x.product === r.product.code; }) : [];
      tb.appendChild(h('tr', h('td', h('div', r.product.name), h('div.cell-sub', r.product.code)),
        h('td', src.map(function (x) { return x.companyName; }).join('، ') || '—'),
        h('td', src.map(function (x) { return x.basis; }).join('، ') || h('span.muted', 'دریافت نشده')),
        h('td.num', tons(sum(r.base) * w(r.product))),
        h('td.num', r.icSource ? tons((sum(r.base) + sum(r.promo) + sum(r.ic)) * w(r.product)) : '—'),
        h('td.num', tons(sum(r.final) * w(r.product)))));
    });
    t.appendChild(tb);
    c.body.appendChild(h('div.table-wrap', t));
    return c.el;
  }
  function scopeLabel(x) { return x.productId ? S.name('products', x.productId) : x.familyId ? 'خانواده ' + S.name('families', x.familyId) : 'کل شرکت'; }
  function listCard(entity, title, ic, span, recs, cells, headers, defaults) {
    var c = UI.card({ title: title, icon: ic, span: span, flush: true, tools: [h('button.btn.btn-sm.btn-primary', { type: 'button', html: icon('plus', 14) + '<span>افزودن</span>', onclick: function () { IBP.form.editRecord(entity, Object.assign({}, defaults), refresh); } })] });
    var t = h('table.data-table');
    t.appendChild(h('thead', h('tr', headers.map(function (x) { return h('th', x); }).concat([h('th', '')]))));
    var tb = h('tbody');
    if (!recs.length) tb.appendChild(h('tr', h('td.empty', { colspan: headers.length + 1 }, 'موردی ثبت نشده است')));
    recs.forEach(function (x) {
      var tr = h('tr.clickable' + (x.active === false ? '.muted' : ''));
      cells(x).forEach(function (v) { tr.appendChild(h('td', String(v))); });
      tr.appendChild(h('td.actions-col', h('button.icon-btn', { type: 'button', title: 'حذف', 'aria-label': 'حذف', html: icon('trash', 15), onclick: function (e) {
        e.stopPropagation();
        UI.confirm('این مورد حذف شود؟', { danger: true, ok: 'حذف' }).then(function (ok) { if (ok) { S.remove(entity, [x.id]); refresh(); } });
      } })));
      tr.addEventListener('click', function () { IBP.form.editRecord(entity, x, refresh); });
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    c.body.appendChild(h('div.table-wrap', t));
    return c.el;
  }

  /* ======================= ظرفیت‌سنجی ======================= */
  var capView = 'plan';
  function renderCapacity(root) {
    var R = IBP.flow.compute(), cap = R.capacity, plan = cap.plan, k = R.kpi, st = S.settings();
    var seg = h('div.seg');
    [['plan', 'بار برنامه (با محدودیت)'], ['rccp', 'نیاز بدون محدودیت (RCCP)']].forEach(function (u) { seg.appendChild(h('button' + (capView === u[0] ? '.on' : ''), { type: 'button', onclick: function () { capView = u[0]; IBP.app.render(true); } }, u[1])); });
    root.appendChild(head(R, 'capacity', [seg]));
    var peak = 0;
    plan.resources.forEach(function (x) { peak = Math.max(peak, x.peak || 0); });
    var verdict = k.capShortTons > 0.5 ? { level: 'critical', t: 'قابل تولید نیست: ' + tons(k.capShortTons) + ' تن کسری' } : { level: 'good', t: 'کل تقاضای تأییدشده قابل تولید است' };
    root.appendChild(h('div.flow-verdict.lv-' + verdict.level, { html: icon(verdict.level === 'good' ? 'good' : 'critical', 22) + '<b>' + F.escape(verdict.t) + '</b><span>' + F.escape('با ظرفیت عادی، خط جایگزین، پیش‌ساخت تا ' + F.num(st.prebuildMonths !== undefined ? st.prebuildMonths : 3) + ' ماه و اضافه‌کاری تا ' + F.pct(st.overtimePct !== undefined ? st.overtimePct : 0.1, 0)) + '</span>' }));
    root.appendChild(kpiRow([
      { label: 'میانگین بهره‌برداری خطوط', icon: 'factory', value: plan.kpi.avgUtil, format: function (v) { return F.pct(v, 0); } },
      { label: 'اوج بهره‌برداری', icon: 'alert', value: peak, format: function (v) { return F.pct(v, 0); }, foot: peak > 1.0001 ? UI.statusBadge('warning', 'با اضافه‌کاری') : UI.statusBadge('good', 'در ظرفیت عادی') },
      { label: 'ساعت اضافه‌کاری', icon: 'clock', value: plan.kpi.overtimeHours, format: function (v) { return F.num(v, 0); }, unit: 'ساعت' },
      { label: 'پیش‌ساخت برای ماه‌های اوج', icon: 'stack', value: plan.kpi.prebuildTons || 0, format: function (v) { return F.num(v, 0); }, unit: 'تن' }
    ]));
    root.appendChild(logic('منطق ظرفیت‌سنجی', [
      'ظرفیت ماهانه هر خط = شیفت × ساعت هر شیفت × روز کاری × راندمان (OEE).',
      'مرحله ۱ — تقاضا: نیاز تولید = تقاضای تأییدشده − موجودی؛ به ترتیب اولویت، خط اصلی، خط جایگزین، پیش‌ساخت (با رعایت ماندگاری) و اضافه‌کاری. ساعت راه‌اندازی هر محصول در هر ماه به بار خط اضافه می‌شود.',
      'مرحله ۲ — ذخیره اطمینان: فقط با ظرفیت باقی‌مانده پس از تقاضا ساخته می‌شود تا ذخیره جای تقاضا را نگیرد.',
      'محدودیت مواد: تولید هر ماه از موجودی و ورود مواد بیشتر نمی‌شود؛ سفارش جدید زودتر از زمان تأمین نمی‌رسد (مگر در حالت «خرید فوری»).',
      'آنچه با همه این‌ها تأمین نشود «کسری ظرفیت» است و از برنامه قابل تأمین کم می‌شود.',
      'RCCP: ساعت لازم برای کل تقاضا روی خط اصلی بدون هیچ محدودیتی — برای دیدن فشار واقعی تقاضا بر خطوط.'
    ]));
    var grid = h('div.dash-grid');
    root.appendChild(grid);
    var hm = UI.card({ title: capView === 'plan' ? 'بهره‌برداری خطوط در برنامه' : 'نیاز بدون محدودیت (RCCP)', sub: 'سبز زیر ' + F.pct(st.utilizationWarn || 0.85, 0) + '، کهربایی تا ' + F.pct(st.utilizationMax || 1, 0) + '، قرمز بیشتر', icon: 'factory', span: 12 });
    var hmb = h('div');
    hm.body.appendChild(hmb);
    grid.appendChild(hm.el);
    C.heatmap(hmb, {
      rows: plan.resources.map(function (x) { return { id: x.resource.id, label: x.resource.name, sub: F.num(x.cap, 0) + ' ساعت/ماه', x: x }; }),
      cols: R.periods.map(function (p, i) { return { id: i, label: short(p) }; }),
      value: function (row, col) { var a = capView === 'plan' ? row.x.util : row.x.rccp; return a ? a[col.id] : null; },
      format: function (v) { return F.pct(v, 0); },
      color: function (v) { return v === null ? 'transparent' : v > (st.utilizationMax || 1) + 0.0001 ? 'var(--critical-soft)' : v > (st.utilizationWarn || 0.85) ? 'var(--warning-soft)' : 'var(--good-soft)'; },
      title: function (row, col) { return row.label + ' · ' + J.label(R.periods[col.id]); }
    });
    var gc = UI.card({ title: 'کسری‌های ظرفیت', sub: cap.gaps.length ? 'به ترتیب ارزش فروش' : 'کسری وجود ندارد', icon: 'alert', span: 7, flush: true });
    if (cap.gaps.length) {
      var t = h('table.data-table');
      t.appendChild(h('thead', h('tr', ['محصول', 'ماه', 'کسری (واحد)', 'تن', 'ارزش (میلیارد)', 'خط / ماده', 'گزینه پیشنهادی'].map(function (c, i) { return h('th' + (i >= 2 && i <= 4 ? '.num' : ''), c); }))));
      var tb = h('tbody');
      cap.gaps.slice(0, 40).forEach(function (g) {
        var line = g.resource ? plan.resources.filter(function (x) { return x.resource.id === g.resource.id; })[0] : null;
        var opt = g.cause === 'material' ? 'کمبود ماده ← سفارش فوری یا جایگزین' : line && line.util[g.t] > 1.05 ? 'شیفت اضافه یا برون‌سپاری' : 'پیش‌ساخت در ماه‌های قبل';
        tb.appendChild(h('tr', h('td', g.product.name), h('td', J.label(g.period)), h('td.num', F.num(g.qty)), h('td.num', tons(g.tons)), h('td.num', bn(g.value)), h('td', g.material ? 'ماده: ' + g.material.name : g.resource ? g.resource.name : '—'), h('td', opt)));
      });
      t.appendChild(tb);
      gc.body.appendChild(h('div.table-wrap', t));
    } else gc.body.appendChild(h('div.card-body', { html: UI.statusBadge('good', 'همه تقاضای تأییدشده با ظرفیت فعلی قابل تولید است') }));
    grid.appendChild(gc.el);
    // گلوگاه مواد: تولید محدودشده به‌خاطر موجودی و ورود مواد
    var mg = cap.materialGate || { materials: [] };
    var ipChk = h('input', { type: 'checkbox' });
    ipChk.checked = !!R.cfg.immediatePurchase;
    ipChk.addEventListener('change', function () { S.saveSettings({ immediatePurchase: ipChk.checked }); refresh(); });
    var bc = UI.card({ title: 'گلوگاه مواد', sub: mg.materials.length ? 'تولید با موجودی و ورود مواد محدود شد' : 'هیچ ماده‌ای تولید را محدود نکرد', icon: 'warehouse', span: 12, flush: !!mg.materials.length,
      tools: [h('label.chk', { title: 'فرض: مواد غیرکلیدی بدون رعایت زمان تأمین در دسترس است' }, ipChk, h('span', 'خرید فوری'))] });
    if (mg.materials.length) {
      var bt = h('table.data-table');
      bt.appendChild(h('thead', h('tr', ['ماده', 'نوع', 'زمان تأمین (ماه)', 'ماه‌های محدود', 'محصولات متأثر', 'کسری تولید (تن)'].map(function (c, i) { return h('th' + (i === 2 || i === 5 ? '.num' : ''), c); }))));
      var bb = h('tbody');
      mg.materials.forEach(function (b) {
        var tn = 0;
        Object.keys(b.products).forEach(function (pid) { var p = S.get('products', pid); if (p) tn += b.products[pid] * w(p); });
        bb.appendChild(h('tr', h('td', b.material.name), h('td', b.key ? 'کلیدی' : b.ic ? 'درون‌گروهی' : 'سایر'), h('td.num', F.num(b.leadMonths)),
          h('td', b.months.slice().sort(function (a, c) { return a - c; }).map(function (t) { return short(R.periods[t]); }).join('، ')),
          h('td', Object.keys(b.products).map(function (pid) { return S.name('products', pid); }).slice(0, 4).join('، ') + (Object.keys(b.products).length > 4 ? ' …' : '')),
          h('td.num', tons(tn))));
      });
      bt.appendChild(bb);
      bc.body.appendChild(h('div.table-wrap', bt));
    } else bc.body.appendChild(h('div.card-body', { html: UI.statusBadge('good', R.cfg.immediatePurchase ? 'حالت خرید فوری فعال است' : 'موجودی و سفارش‌های مواد کافی است') }));
    grid.appendChild(bc.el);
    // پارامترهای ظرفیت (پویا)
    var pc = UI.card({ title: 'اهرم‌های ظرفیت', sub: 'با تغییر، برنامه بلافاصله دوباره محاسبه می‌شود', icon: 'settings', span: 5 });
    var ot = h('input', { type: 'number', min: 0, max: 100, step: 1, value: Math.round((st.overtimePct !== undefined ? st.overtimePct : 0.1) * 100) });
    var pb = h('input', { type: 'number', min: 0, max: 12, step: 1, value: st.prebuildMonths !== undefined ? st.prebuildMonths : 3 });
    var fr = h('input', { type: 'number', min: 0, max: 6, step: 1, value: st.frozenMonths || 0 });
    [[ot, function (v) { return { overtimePct: Math.max(0, v) / 100 }; }], [pb, function (v) { return { prebuildMonths: Math.max(0, Math.round(v)) }; }], [fr, function (v) { return { frozenMonths: Math.max(0, Math.round(v)) }; }]].forEach(function (x) {
      x[0].addEventListener('change', function () { var v = F.parseNumber(x[0].value); if (v === null) return; S.saveSettings(x[1](v)); refresh(); });
    });
    pc.body.appendChild(h('div.form-grid',
      h('div.field', h('label', 'سقف اضافه‌کاری (درصد ظرفیت)'), ot),
      h('div.field', h('label', 'حداکثر ماه پیش‌ساخت'), pb),
      h('div.field', h('label', 'افق منجمد (ماه)'), fr),
      h('div.field', h('label', 'ظرفیت و راندمان خطوط'), h('a.btn', { href: '#/masterdata/resources' }, 'ویرایش خطوط'))));
    grid.appendChild(pc.el);
    root.appendChild(stepNav(R, 'capacity'));
  }

  /* ======================= مواد و ذخیره اطمینان ======================= */
  var mrpSel = null;
  function renderMrp(root) {
    var R = IBP.flow.compute(), M = R.mrp, cfg = R.cfg, st = S.settings();
    root.appendChild(head(R, 'mrp', [UI.excelButton('خروجی برنامه خرید', function () { return exportMrp(R); })]));
    var orders = sum(M.rows.map(function (r) { return r.releases.filter(function (q) { return q > 0; }).length; }));
    root.appendChild(kpiRow([
      { label: 'ارزش خرید ۱۲ ماه', icon: 'coins', value: sum(M.purchaseValue) / 1e9, format: function (v) { return F.num(v, 0); }, unit: 'میلیارد ریال' },
      { label: 'سفارش‌های برنامه‌ای', icon: 'truck', value: orders, format: F.num, foot: F.num(M.rows.filter(function (r) { return !r.semi; }).length) + ' ماده' },
      { label: 'سفارش دیرهنگام', icon: 'alert', value: M.lateCount, format: F.num, foot: M.lateCount ? UI.statusBadge('warning', 'خرید فوری') : UI.statusBadge('good', 'به‌موقع') },
      { label: 'ذخیره اطمینان کالا', icon: 'stack', value: sum(R.demand.rows.map(function (r) { return (r.ssInfo ? r.ssInfo.ss : 0) * w(r.product); })), format: function (v) { return F.num(v, 0); }, unit: 'تن', foot: 'میانگین ماهانه' }
    ]));
    root.appendChild(logic('منطق ذخیره اطمینان و MRP', [
      'ذخیره اطمینان (روش استاندارد با عدم قطعیت تقاضا و زمان تأمین): <b dir="ltr">SS = z × √( L × σd² + d̄² × σL² )</b>',
      'z از سطح خدمت هر کالا طبق ماتریس ABC × XYZ پایین صفحه؛ d̄ = میانگین تقاضای ماهانه؛ σd = خطای پیش‌بینی (RMSE بک‌تست) بر حسب واحد ماهانه؛ L و σL = میانگین و انحراف معیار زمان تأمین بر حسب ماه.',
      'برای محصول: L = زمان تولید (' + F.num(cfg.prodLeadDays) + ' روز) + دوره بازبینی (' + F.num(cfg.fgReviewDays) + ' روز) و σL = ' + F.num(cfg.prodLeadStdDays) + ' روز. برای مواد: زمان تأمین و انحراف معیار آن از داده پایه ماده؛ σd ماده از خطای پیش‌بینی محصولات مصرف‌کننده.',
      'MRP: نیاز ناخالص = تولید × مقدار BOM × (۱ + ضایعات)؛ مواد نیمه‌ساخته (مثل آرد) به ماده مبنا تبدیل می‌شوند. اگر موجودی پیش‌بینی‌شده از ذخیره اطمینان کمتر شود، سفارش (با حداقل سفارش) ثبت و تاریخ ثبت آن به اندازه زمان تأمین جلوتر می‌رود. نقطه سفارش ROP = d̄ × L + SS.'
    ]));
    var grid = h('div.dash-grid');
    root.appendChild(grid);
    // ماتریس سطح خدمت
    var slc = UI.card({ title: 'سطح خدمت ABC × XYZ', sub: 'قابل ویرایش؛ بر ذخیره اطمینان همه کالاها اثر می‌گذارد', icon: 'target', span: 4 });
    var mt = h('table.data-table.sl-matrix');
    mt.appendChild(h('thead', h('tr', h('th', ''), ['X', 'Y', 'Z'].map(function (x) { return h('th.num', x + (x === 'X' ? ' (پایدار)' : x === 'Y' ? ' (متغیر)' : ' (نامنظم)')); }))));
    var mtb = h('tbody');
    ['A', 'B', 'C'].forEach(function (a) {
      var tr = h('tr', h('th', a));
      ['X', 'Y', 'Z'].forEach(function (x) {
        var inp = h('input.cell-input', { type: 'text', inputmode: 'decimal', value: F.num(cfg.sl[a + x] * 100, 1), 'aria-label': a + x });
        inp.addEventListener('change', function () {
          var v = F.parseNumber(inp.value); if (v === null || v < 50 || v > 99.99) { UI.toast('سطح خدمت بین ۵۰ و ۹۹٫۹۹ درصد', 'warning'); return; }
          var m = Object.assign({}, st.slMatrix || {}); m[a + x] = v / 100; S.saveSettings({ slMatrix: m }); refresh();
        });
        tr.appendChild(h('td', inp));
      });
      mtb.appendChild(tr);
    });
    mt.appendChild(mtb);
    slc.body.appendChild(mt);
    grid.appendChild(slc.el);
    // ذخیره اطمینان محصولات
    var ssc = UI.card({ title: 'ذخیره اطمینان محصولات', sub: 'میانگین ماهانه افق برنامه', icon: 'stack', span: 8, flush: true });
    var t = h('table.data-table');
    t.appendChild(h('thead', h('tr', ['محصول', 'کلاس', 'سطح خدمت', 'z', 'تقاضای ماهانه d̄', 'σd', 'L (ماه)', 'σL (ماه)', 'SS (واحد)', 'SS (روز)'].map(function (c, i) { return h('th' + (i >= 2 ? '.num' : ''), c); }))));
    var tb = h('tbody');
    R.demand.rows.filter(function (r) { return r.ssInfo; }).sort(function (a, b) { return b.ssInfo.ss * w(b.product) - a.ssInfo.ss * w(a.product); }).forEach(function (r) {
      var x = r.ssInfo;
      tb.appendChild(h('tr', h('td', r.product.name), h('td', (x.abc || '') + (x.xyz || '')), h('td.num', F.pct(x.sl, 1)), h('td.num', F.num(x.z, 2)), h('td.num', F.num(x.d)), h('td.num', F.num(x.sd)),
        h('td.num', F.num(x.L, 2)), h('td.num', F.num(x.sL, 2)), h('td.num', F.num(x.ss)), h('td.num', F.num(x.days, 1))));
    });
    t.appendChild(tb);
    ssc.body.appendChild(h('div.plan-wrap', { style: { maxHeight: '380px' } }, t));
    grid.appendChild(ssc.el);
    // مواد
    var mc = UI.card({ title: 'برنامه مواد (MRP)', sub: 'روی هر ماده کلیک کنید', icon: 'warehouse', span: 12, flush: true });
    var mtab = h('table.data-table');
    mtab.appendChild(h('thead', h('tr', ['ماده', 'نوع', 'کلاس', 'سطح خدمت', 'نیاز ۱۲ ماه', 'موجودی', 'SS', 'ROP', 'سفارش ۱۲ ماه', 'ارزش (میلیارد)', 'وضعیت'].map(function (c, i) { return h('th' + (i >= 4 && i <= 9 ? '.num' : ''), c); }))));
    var mtb2 = h('tbody');
    var detail = h('div');
    if (!mrpSel && M.rows[0]) mrpSel = M.rows[0].material.id;
    M.rows.forEach(function (r) {
      var m = r.material, u = m.uom === 'کیلوگرم' ? 'تن' : m.uom, cv = function (q) { return m.uom === 'کیلوگرم' ? q / 1000 : q; };
      var status = r.key ? (sum(r.short) > 0 ? UI.statusBadge('critical', 'کسری ماده کلیدی') : UI.statusBadge('info', 'ماده کلیدی — برنامه خرید')) : r.semi ? UI.statusBadge('neutral', 'تولید داخلی از ' + S.name('materials', m.madeFromId)) : r.late.length ? UI.statusBadge('warning', 'سفارش دیرهنگام') : UI.statusBadge('good', 'به‌موقع');
      var tr = h('tr.clickable' + (mrpSel === m.id ? '.sel' : ''),
        h('td', h('div', m.name), h('div.cell-sub', m.code + (r.supplier ? ' · ' + r.supplier.name : ''))), h('td', m.type || ''), h('td', r.semi ? '—' : r.abc + r.xyz), h('td.num', r.semi ? '—' : F.pct(r.sl, 0)),
        h('td.num', F.num(cv(sum(r.gross)), 0) + ' ' + u), h('td.num', F.num(cv(r.onHand), 0)), h('td.num', F.num(cv(r.ss), 0)), h('td.num', F.num(cv(r.rop), 0)),
        h('td.num', F.num(cv(sum(r.receipts)), 0)), h('td.num', bn(sum(r.purchaseValue))), h('td', { html: status }));
      tr.addEventListener('click', function () { mrpSel = m.id; mtb2.querySelectorAll('tr').forEach(function (x) { x.classList.remove('sel'); }); tr.classList.add('sel'); drawMat(); });
      mtb2.appendChild(tr);
    });
    mtab.appendChild(mtb2);
    mc.body.appendChild(h('div.table-wrap', mtab));
    mc.body.appendChild(detail);
    grid.appendChild(mc.el);
    function drawMat() {
      detail.textContent = '';
      var r = M.rows.filter(function (x) { return x.material.id === mrpSel; })[0];
      if (!r) return;
      var m = r.material, cv = function (q) { return m.uom === 'کیلوگرم' ? q / 1000 : q; }, f1 = function (v) { return F.num(v, Math.abs(v) < 10 ? 1 : 0); };
      detail.appendChild(h('div.flow-sub-head', m.name + ' — ' + (m.uom === 'کیلوگرم' ? 'تن' : m.uom) + ' · زمان تأمین ' + F.num(r.leadMonths) + ' ماه · ' + (r.key ? 'ورود از برنامه خرید ماده کلیدی' : r.semi ? 'تولید داخلی' : 'سفارش برنامه‌ای MRP')));
      detail.appendChild(monthTable(R.periods, [
        { label: 'نیاز ناخالص', values: r.gross.map(cv), fmt: f1 },
        { label: r.semi ? 'تولید برنامه‌ای' : 'ورود (سفارش)', values: r.receipts.map(cv), fmt: f1 },
        { label: r.semi ? '' : 'ثبت سفارش', values: r.releases.map(cv), fmt: f1 },
        { label: 'موجودی پایان ماه', values: r.projected.map(cv), fmt: f1, total: null, cellCls: function (v) { return v < 0 ? 'st-short' : v < cv(r.ss) ? 'st-ss' : null; } },
        { label: 'ارزش خرید (میلیارد ریال)', values: r.purchaseValue.map(function (v) { return v / 1e9; }), fmt: function (v) { return F.num(v, 1); } }
      ].filter(function (x) { return x.label; }), { first: 'ماه' }));
    }
    drawMat();
    var pv = UI.card({ title: 'ارزش خرید ماهانه', sub: 'میلیارد ریال، بر اساس ماه ورود', icon: 'coins', span: 12 });
    var pvb = h('div');
    pv.body.appendChild(pvb);
    grid.appendChild(pv.el);
    setTimeout(function () { C.columns(pvb, { labels: R.periods.map(short), series: [{ name: 'خرید', values: M.purchaseValue.map(function (v) { return v / 1e9; }) }], format: function (v) { return F.num(v, 0); }, height: 220 }); }, 0);
    root.appendChild(stepNav(R, 'mrp'));
  }

  /* ======================= جریان نقدینگی ======================= */
  function renderCash(root) {
    var R = IBP.flow.compute(), CS = R.cash, cfg = R.cfg, st = S.settings();
    root.appendChild(head(R, 'cash', [UI.excelButton('خروجی جریان نقدینگی', function () { return exportCash(R); })]));
    var last = CS.closing[CS.closing.length - 1];
    root.appendChild(kpiRow([
      { label: 'موجودی نقد ابتدای دوره', icon: 'coins', value: CS.opening / 1e9, format: function (v) { return F.num(v, 0); }, unit: 'میلیارد' },
      { label: 'منابع ۱۲ ماه', icon: 'trend', value: sum(CS.inTot) / 1e9, format: function (v) { return F.num(v, 0); }, unit: 'میلیارد', foot: 'مصارف: ' + bn(sum(CS.outTot)) },
      { label: 'کمترین مانده نقد', icon: 'alert', value: CS.minBal / 1e9, format: function (v) { return F.num(v, 0); }, unit: 'میلیارد', foot: J.label(R.periods[CS.minIdx]) + ' · ' + (CS.minBal < CS.minCash ? UI.statusBadge(CS.minBal < 0 ? 'critical' : 'warning', 'کمتر از حداقل ' + bn(CS.minCash)) : UI.statusBadge('good', 'بالای حداقل')) },
      { label: 'مانده پایان ۱۲ ماه', icon: 'target', value: last / 1e9, format: function (v) { return F.num(v, 0); }, unit: 'میلیارد', foot: CS.fundingNeed > 0 ? 'نیاز تأمین مالی تا ' + bn(CS.fundingNeed) + ' میلیارد' : 'بدون نیاز به تأمین مالی' }
    ]));
    root.appendChild(logic('منطق جریان نقدینگی', [
      'وصول فروش: فروش قابل تأمین هر ماه × قیمت (با تورم قیمت، تخفیف کانال و اثر قیمت طرح‌ها)؛ ' + F.pct(cfg.cashSalesShare, 0) + ' نقد همان ماه و بقیه پس از ' + F.num(CS.dso, 0) + ' روز (دوره وصول).',
      'پرداخت خرید مواد: ارزش هر سفارش MRP و برنامه خرید ماده کلیدی؛ پیش‌پرداخت تأمین‌کننده در ماه ثبت سفارش و باقی‌مانده پس از «مهلت پرداخت» در ماه ورود کالا.',
      'تسهیلات: مبلغ اصل در ماه دریافت به منابع؛ سود و اصل اقساط طبق روش بازپرداخت و دوره تنفس به مصارف.',
      'اقلام دیگر منابع و مصارف (حقوق، سربار، انرژی، مالیات، سرمایه‌ای و …) با مبلغ، تکرار و رشد ماهانه خودشان؛ هر قلم جدید را می‌توانید اضافه کنید.',
      'مانده پایان ماه = مانده ابتدا + منابع − مصارف؛ اگر از حداقل نقد کمتر شود، نیاز به تأمین مالی نمایش داده می‌شود.'
    ]));
    var grid = h('div.dash-grid');
    root.appendChild(grid);
    var ch = UI.card({ title: 'منابع، مصارف و مانده نقد', sub: 'میلیارد ریال', icon: 'chart', span: 12 });
    var chb = h('div');
    ch.body.appendChild(chb);
    grid.appendChild(ch.el);
    setTimeout(function () {
      C.columns(chb, { labels: R.periods.map(short), series: [{ name: 'منابع', values: CS.inTot.map(function (v) { return v / 1e9; }), color: 'var(--good)' }, { name: 'مصارف', values: CS.outTot.map(function (v) { return v / 1e9; }), color: 'var(--critical)' }],
        lines: [{ name: 'مانده پایان ماه', values: CS.closing.map(function (v) { return v / 1e9; }) }], refLine: { value: CS.minCash / 1e9, label: 'حداقل نقد' }, format: function (v) { return F.num(v, 0); }, height: 290 });
    }, 0);
    // جدول منابع و مصارف
    var tc = UI.card({ title: 'جدول منابع و مصارف', sub: 'میلیارد ریال', icon: 'table', span: 12, flush: true });
    var f1 = function (v) { return F.num(v / 1e9, Math.abs(v) < 1e10 ? 1 : 0); };
    var rows = [{ label: 'مانده ابتدای ماه', values: CS.closing.map(function (c, t) { return t ? CS.closing[t - 1] : CS.opening; }), fmt: f1, total: null, cls: 'pt-d1' }];
    rows.push({ label: 'منابع', values: CS.inTot, fmt: f1, cls: 'pt-d0' });
    Object.keys(CS.inflow).forEach(function (k) { rows.push({ label: '   ' + k, values: CS.inflow[k], fmt: f1 }); });
    rows.push({ label: 'مصارف', values: CS.outTot, fmt: f1, cls: 'pt-d0' });
    Object.keys(CS.outflow).forEach(function (k) { rows.push({ label: '   ' + k, values: CS.outflow[k], fmt: f1 }); });
    rows.push({ label: 'خالص جریان نقد', values: CS.net, fmt: f1, cls: 'pt-d1' });
    rows.push({ label: 'مانده پایان ماه', values: CS.closing, fmt: f1, total: null, cls: 'pt-d0', cellCls: function (v) { return v < 0 ? 'st-short' : v < CS.minCash ? 'st-ss' : null; } });
    tc.body.appendChild(monthTable(R.periods, rows, { first: 'شرح' }));
    grid.appendChild(tc.el);
    // پارامترها
    var pc = UI.card({ title: 'پارامترهای نقدینگی', icon: 'settings', span: 4 });
    var fld = function (label, key, scale, hint) {
      var inp = h('input', { type: 'text', inputmode: 'decimal', value: st[key] !== undefined && st[key] !== null && st[key] !== '' ? String(Math.round(st[key] / scale * 10) / 10) : '' });
      inp.addEventListener('change', function () { var v = F.parseNumber(inp.value); var p = {}; p[key] = v === null ? null : v * scale; S.saveSettings(p); refresh(); });
      return h('div.field', h('label', label), inp, hint ? h('div.hint', hint) : null);
    };
    pc.body.appendChild(h('div.form-grid',
      fld('موجودی نقد ابتدای دوره (میلیارد)', 'openingCash', 1e9),
      fld('حداقل نقد مطلوب (میلیارد)', 'minCash', 1e9),
      fld('سهم فروش نقدی (درصد)', 'cashSalesShare', 0.01),
      fld('دوره وصول فروش اعتباری (روز)', 'creditDays', 1, 'خالی = از مهلت پرداخت مشتریان (' + F.num(CS.dso, 0) + ' روز)'),
      fld('مطالبات ابتدای دوره (میلیارد)', 'openingAR', 1e9),
      fld('بدهی تجاری ابتدای دوره (میلیارد)', 'openingAP', 1e9)));
    grid.appendChild(pc.el);
    var items = S.all('cashItems');
    var ic = listCard('cashItems', 'اقلام منابع و مصارف', 'coins', 8, items, function (x) {
      return [x.name, x.direction, x.category || '', bn(x.amount), x.frequency || 'ماهانه', x.growth ? F.signedPct(x.growth) : '—'];
    }, ['عنوان', 'نوع', 'گروه', 'مبلغ (میلیارد)', 'تکرار', 'رشد ماهانه'], { direction: 'مصارف', category: 'سایر مصارف', frequency: 'ماهانه', amount: 0, growth: 0 });
    grid.appendChild(ic);
    grid.appendChild(listCard('loans', 'تسهیلات', 'stack', 12, S.all('loans'), function (x) {
      return [x.name, bn(x.principal), J.label(x.drawPeriod), F.pct(x.annualRate || 0, 0), F.num(x.termMonths || 0) + ' ماه' + (x.graceMonths ? ' + تنفس ' + F.num(x.graceMonths) : ''), x.method || ''];
    }, ['عنوان', 'اصل (میلیارد)', 'ماه دریافت', 'نرخ سالانه', 'مدت', 'روش بازپرداخت'], { drawPeriod: R.cycle, annualRate: 0.23, termMonths: 12, graceMonths: 0, method: 'اقساط مساوی' }));
    root.appendChild(stepNav(R, 'cash'));
  }

  /* ======================= ورود داده و قالب‌ها ======================= */
  function renderData(root) {
    var R = IBP.flow.compute(), st = S.settings(), cycle = R.cycle;
    root.appendChild(stepStrip(R, 'data'));
    root.appendChild(UI.pageHead({ title: 'ورود داده و قالب‌های Excel', actions: [UI.excelButton('قالب کامل همه داده‌ها', function () {
      return IBP.dataio.downloadTemplate({ data: 'current', filename: 'قالب کامل IBP — ' + (st.companyName || '') });
    }, { primary: true })] }));
    var hist = J.range(J.addMonths(cycle, -24), 24), set = new Set(hist);
    var TPL = [
      { icon: 'chart', title: 'فروش گذشته', desc: 'ورودی پیش‌بینی تقاضا: برای هر ماه و هر محصول، مقدار و مبلغ فروش (مشتری اختیاری). دست‌کم ۲۴ ماه برای دیدن فصل‌ها.',
        entities: ['families', 'products', 'customers', 'salesActuals'], rowsFor: { salesActuals: S.all('salesActuals').filter(function (s) { return set.has(s.period); }) }, file: 'قالب فروش گذشته' },
      { icon: 'stack', title: 'ماده کلیدی، موجودی و برنامه خرید', desc: 'موجودی مواد و سفارش در راه، و برنامه ورود ماهانه ماده کلیدی (ذرت، گندم، جوانه، روغن خام) با قیمت خرید.',
        entities: ['suppliers', 'materials', 'materialInventory', 'materialPurchases'], file: 'قالب مواد و برنامه خرید' },
      { icon: 'sparkles', title: 'پروموشن‌ها و نظر ذینفعان', desc: 'طرح‌های فروش با دوره و درصد اثر، و نظر مدیر فروش، بازاریابی، مدیرعامل و … به‌صورت درصد تغییر یا مقدار جایگزین.',
        entities: ['families', 'products', 'promotions', 'demandInputs'], file: 'قالب پروموشن و نظر ذینفعان' },
      { icon: 'coins', title: 'منابع و مصارف و تسهیلات', desc: 'حقوق و دستمزد، سربار، انرژی، مالیات، سرمایه‌ای و سایر اقلام با مبلغ و تکرار؛ وام‌ها با نرخ، مدت و روش بازپرداخت.',
        entities: ['cashItems', 'loans'], file: 'قالب منابع و مصارف' },
      { icon: 'database', title: 'داده‌های پایه تولید', desc: 'محصولات، BOM، خطوط و مسیر تولید، موجودی کالا و شرایط پرداخت تأمین‌کنندگان.',
        entities: ['plants', 'warehouses', 'families', 'products', 'resources', 'routings', 'suppliers', 'materials', 'bom', 'inventory'], file: 'قالب داده‌های پایه' }
    ];
    var grid = h('div.dash-grid');
    root.appendChild(grid);
    var tc = UI.card({ title: 'قالب‌ها', sub: 'هر قالب با داده فعلی همین شرکت پر می‌شود؛ ویرایش کنید و دوباره بارگذاری کنید', icon: 'excel', span: 7 });
    var tg = h('div.flow-tpls');
    TPL.forEach(function (t) {
      var counts = t.entities.map(function (e) { return IBP.schema.entity(e).label + ' ' + F.num(t.rowsFor && t.rowsFor[e] ? t.rowsFor[e].length : S.count(e)); }).join(' · ');
      tg.appendChild(h('div.flow-tpl',
        h('div.ft-ic', { html: icon(t.icon, 20) }),
        h('div', h('div.ft-t', t.title), h('div.ft-d', t.desc), h('div.cell-sub', counts)),
        UI.excelButton('دانلود', function () { return IBP.dataio.downloadTemplate({ entities: t.entities, data: 'current', rowsFor: t.rowsFor, filename: t.file + ' — ' + (st.companyName || ''), title: t.title + ': ' + t.desc }); }, { small: true })));
    });
    tc.body.appendChild(tg);
    grid.appendChild(tc.el);
    var up = UI.card({ title: 'بارگذاری فایل', sub: 'فایل قالب (همه برگه‌ها یا بخشی) را اینجا بارگذاری کنید', icon: 'upload', span: 5 });
    up.body.appendChild(IBP.datahub.importZone());
    grid.appendChild(up.el);
    var rd = UI.card({ title: 'آمادگی داده برای چرخه', icon: 'good', span: 5 });
    var cl = h('ul.check-list');
    IBP.flow.readiness().forEach(function (x) { cl.appendChild(h('li', { html: UI.statusBadge(x.ok ? (x.warn ? 'warning' : 'good') : 'critical', x.ok ? 'کامل' : 'ناقص') }, h('span', x.label), h('span.cl-detail', typeof x.value === 'string' ? x.value : F.num(x.value)))); });
    rd.body.appendChild(cl);
    grid.appendChild(rd.el);
    var mode = UI.card({ title: 'نوع برنامه‌ریزی این شرکت', icon: 'route', span: 7 });
    var ms = h('div.seg');
    [['supply', 'ماده‌محور (از موجودی ماده کلیدی)'], ['demand', 'تقاضامحور (از تقاضا به نیاز مواد)']].forEach(function (m) {
      ms.appendChild(h('button' + (R.cfg.mode === m[0] ? '.on' : ''), { type: 'button', onclick: function () { S.saveSettings({ planMode: m[0] }); refresh(); IBP.app.refresh(); } }, m[1]));
    });
    mode.body.appendChild(ms);
    mode.body.appendChild(h('p.muted', { style: { marginTop: '10px' } }, R.cfg.mode === 'supply'
      ? 'مبنای برنامه: ' + ((R.envelope.keys || []).map(function (x) { return x.material.name; }).join('، ') || 'ماده کلیدی تعریف نشده') + '. برای تغییر، در داده‌های پایه گزینه «ماده کلیدی» مواد را تنظیم کنید.'
      : 'برنامه از تقاضای نهایی شروع می‌شود و نیاز همه مواد با MRP محاسبه می‌شود.'));
    mode.body.appendChild(h('a.btn.btn-sm', { href: '#/masterdata/materials', style: { marginTop: '6px' } }, 'مواد اولیه و ماده کلیدی'));
    grid.appendChild(mode.el);
  }

  /* ======================= خروجی Excel ======================= */
  function exportDemand(R) {
    var cols = [{ header: 'کد', value: function (r) { return r.product.code; }, type: 'text' }, { header: 'محصول', value: function (r) { return r.product.name; }, type: 'text', width: 30 },
      { header: 'پایه (واحد)', value: function (r) { return sum(r.base); }, type: 'num' }, { header: 'پروموشن', value: function (r) { return sum(r.promo); }, type: 'num' },
      { header: 'ذینفعان', value: function (r) { return sum(r.stake); }, type: 'num' }, { header: 'نهایی', value: function (r) { return sum(r.final); }, type: 'num' },
      { header: 'قابل تأمین', value: function (r) { return sum(r.feasible); }, type: 'num' }, { header: 'تن نهایی', value: function (r) { return sum(r.final) * w(r.product); }, type: 'num' }]
      .concat(R.periods.map(function (p, t) { return { header: J.label(p), value: function (r) { return r.final[t]; }, type: 'num' }; }));
    return IBP.excel.exportTables({ filename: 'تقاضای نهایی ' + J.label(R.cycle), sheets: [{ name: 'تقاضای نهایی', title: 'تقاضای نهایی — ' + J.label(R.cycle), columns: cols, rows: R.demand.rows }] });
  }
  function exportMrp(R) {
    var rows = [];
    R.mrp.rows.forEach(function (r) {
      R.periods.forEach(function (p, t) {
        if (r.receipts[t] > 0 || r.releases[t] > 0) rows.push({ m: r.material, per: p, rec: r.receipts[t], rel: r.releases[t], val: r.purchaseValue[t], sup: r.supplier ? r.supplier.name : '' });
      });
    });
    return IBP.excel.exportTables({ filename: 'برنامه خرید مواد ' + J.label(R.cycle), sheets: [
      { name: 'برنامه خرید', title: 'برنامه خرید و ورود مواد', columns: [{ header: 'ماده', value: function (x) { return x.m.name; }, type: 'text', width: 26 }, { header: 'واحد', value: function (x) { return x.m.uom; }, type: 'text' },
        { header: 'ماه', value: function (x) { return J.label(x.per); }, type: 'text' }, { header: 'ثبت سفارش', key: 'rel', type: 'num' }, { header: 'ورود', key: 'rec', type: 'num' }, { header: 'ارزش (ریال)', key: 'val', type: 'money' }, { header: 'تأمین‌کننده', key: 'sup', type: 'text', width: 26 }], rows: rows },
      { name: 'ذخیره اطمینان', title: 'ذخیره اطمینان مواد', columns: [{ header: 'ماده', value: function (r) { return r.material.name; }, type: 'text', width: 26 }, { header: 'کلاس', value: function (r) { return r.abc + r.xyz; }, type: 'text' },
        { header: 'سطح خدمت', key: 'sl', type: 'pct' }, { header: 'd̄', key: 'd', type: 'num' }, { header: 'σd', key: 'sd', type: 'num' }, { header: 'L (ماه)', key: 'L', type: 'num' }, { header: 'σL (ماه)', key: 'sL', type: 'num' }, { header: 'SS', key: 'ss', type: 'num' }, { header: 'ROP', key: 'rop', type: 'num' }], rows: R.mrp.rows.filter(function (r) { return !r.semi; }) }
    ] });
  }
  function cashRows(R) {
    var CS = R.cash, out = [];
    var add = function (label, arr) { var o = { label: label }; R.periods.forEach(function (p, t) { o['m' + t] = arr[t]; }); o.total = sum(arr); out.push(o); };
    add('منابع', CS.inTot); Object.keys(CS.inflow).forEach(function (k) { add('   ' + k, CS.inflow[k]); });
    add('مصارف', CS.outTot); Object.keys(CS.outflow).forEach(function (k) { add('   ' + k, CS.outflow[k]); });
    add('خالص', CS.net); add('مانده پایان ماه', CS.closing);
    return out;
  }
  function exportCash(R) {
    return IBP.excel.exportTables({ filename: 'جریان نقدینگی ' + J.label(R.cycle), sheets: [{ name: 'منابع و مصارف', title: 'جریان نقدینگی ۱۲ ماه — ریال', columns: [{ header: 'شرح', key: 'label', type: 'text', width: 32 }]
      .concat(R.periods.map(function (p, t) { return { header: J.label(p), key: 'm' + t, type: 'money' }; })).concat([{ header: 'جمع', key: 'total', type: 'money' }]), rows: cashRows(R) }] });
  }
  function exportAll(R) {
    var k = R.kpi;
    var sumRows = [
      ['نوع برنامه‌ریزی', IBP.flow.MODE_LABEL[R.cfg.mode]], ['پیش‌بینی پایه (تن)', R.demand.totals.base], ['اثر پروموشن (تن)', R.demand.totals.promo], ['اثر ذینفعان (تن)', R.demand.totals.stake],
      ['تقاضای نهایی (تن)', k.finalTons], ['کسری ماده کلیدی (تن)', k.cutTons], ['کسری ظرفیت (تن)', k.capShortTons], ['قابل تأمین (تن)', k.feasibleTons],
      ['میانگین بهره‌برداری خطوط', k.avgUtil], ['ارزش خرید مواد (ریال)', k.purchases], ['فروش ۱۲ ماه (ریال)', k.revenue], ['کمترین مانده نقد (ریال)', k.minCash], ['نیاز تأمین مالی (ریال)', k.fundingNeed]
    ].map(function (x) { return { k: x[0], v: x[1] }; });
    var dem = R.demand.rows;
    return IBP.excel.exportTables({ filename: 'برنامه یکپارچه ' + J.label(R.cycle), sheets: [
      { name: 'خلاصه', title: 'خلاصه برنامه یکپارچه — ' + J.label(R.cycle), columns: [{ header: 'شاخص', key: 'k', type: 'text', width: 32 }, { header: 'مقدار', key: 'v', type: 'num', width: 22 }], rows: sumRows },
      { name: 'تقاضا', title: 'تقاضای نهایی و قابل تأمین (واحد)', columns: [{ header: 'محصول', value: function (r) { return r.product.name; }, type: 'text', width: 30 }, { header: 'پایه', value: function (r) { return sum(r.base); }, type: 'num' },
        { header: 'نهایی', value: function (r) { return sum(r.final); }, type: 'num' }, { header: 'تخصیص ماده', value: function (r) { return sum(r.approved); }, type: 'num' }, { header: 'قابل تأمین', value: function (r) { return sum(r.feasible); }, type: 'num' },
        { header: 'ذخیره اطمینان (روز)', value: function (r) { return r.ssInfo ? r.ssInfo.days : null; }, type: 'num' }], rows: dem },
      { name: 'نقدینگی', title: 'جریان نقدینگی — ریال', columns: [{ header: 'شرح', key: 'label', type: 'text', width: 32 }].concat(R.periods.map(function (p, t) { return { header: J.label(p), key: 'm' + t, type: 'money' }; })).concat([{ header: 'جمع', key: 'total', type: 'money' }]), rows: cashRows(R) }
    ] });
  }

  IBP.register('home', { title: 'مسیر برنامه‌ریزی', render: renderHome });
  IBP.register('flow-data', { title: 'ورود داده', render: renderData });
  IBP.register('flow-material', { title: 'ماده کلیدی و تناژ', render: renderMaterial });
  IBP.register('flow-forecast', { title: 'پیش‌بینی تقاضا', render: renderForecast });
  IBP.register('flow-demand', { title: 'تقاضای نهایی', render: renderDemand });
  IBP.register('flow-capacity', { title: 'ظرفیت‌سنجی تولید', render: renderCapacity });
  IBP.register('flow-mrp', { title: 'مواد و ذخیره اطمینان', render: renderMrp });
  IBP.register('flow-cash', { title: 'جریان نقدینگی', render: renderCash });
  IBP.flowUI = { stepStatus: stepStatus, decisions: decisions };
})(window.IBP = window.IBP || {});
