/* ابزار مشترک آزمون‌ها (داخل صفحه اجرا می‌شود) */
window.__CASES = window.__CASES || [];
window.__H = (function () {
  var TPL = { ZMC: 'zarmacaron', ZKM: 'zarkam', ARZ: 'ardzar', ZNM: 'zarnam', ROG: 'roghan', MHS: 'mahestan' };
  var loaded = {};
  function sum(a, f) { var s = 0; (a || []).forEach(function (x, i) { s += f ? (f(x, i) || 0) : (x || 0); }); return s; }
  /** ورود به شرکت و بارگذاری دوباره داده نمونه (fresh=true) یا فقط ورود */
  async function enter(code, fresh) {
    var H = IBP.holding, c = H.byCode(code);
    if (!c) throw new Error('company ' + code + ' not found');
    var cur = H.current && H.current();
    if (!cur || cur.code !== c.code) await H.enter(c.id);
    if (fresh !== false || !loaded[code]) { await IBP.seed.load({ templateId: TPL[code] }); loaded[code] = true; }
    if (IBP.flow && IBP.flow.invalidate) IBP.flow.invalidate();
    return IBP.store;
  }
  function flow() { IBP.flow.invalidate(); return IBP.flow.compute(); }
  function tons(rows, key) { return sum(rows, function (r) { return sum(r[key]) * (r.product.unitWeightKg || 0) / 1000; }); }
  function r0(v, d) { var k = Math.pow(10, d || 0); return Math.round(v * k) / k; }
  function add(c) { window.__CASES.push(c); }
  return { enter: enter, flow: flow, sum: sum, tons: tons, r0: r0, add: add, TPL: TPL, S: function () { return IBP.store; } };
})();
