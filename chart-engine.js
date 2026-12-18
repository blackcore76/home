/* chart-engine.js — 차트 판세읽기 규칙 엔진 (market-chartread.html 전용)
   · 모든 판단은 t일 종가까지의 값만 쓴다(미래 값 참조 금지) → 과거 성적 계산과 오늘 판단이 같은 규칙
   · 봉: {d:'YYYY-MM-DD', o,h,l,c,v} 오래된 것부터 */
(function (root) {
  'use strict';
  var K = 5;            // 저점·고점은 앞뒤 5일로 확정 (그래서 5일 늦게 안다)
  var MIN_BARS = 140;

  function sma(a, n) {
    var out = [], s = 0;
    for (var i = 0; i < a.length; i++) {
      s += a[i]; if (i >= n) s -= a[i - n];
      out.push(i >= n - 1 ? s / n : null);
    }
    return out;
  }
  function rsi(c, n) {
    var out = [null], g = 0, l = 0;
    for (var i = 1; i < c.length; i++) {
      var d = c[i] - c[i - 1], u = Math.max(d, 0), w = Math.max(-d, 0);
      if (i <= n) { g += u / n; l += w / n; } else { g = (g * (n - 1) + u) / n; l = (l * (n - 1) + w) / n; }
      out.push(i < n ? null : (g + l === 0 ? 50 : 100 * g / (g + l)));
    }
    return out;
  }
  function atr(b, n) {
    var out = [], a = 0;
    for (var i = 0; i < b.length; i++) {
      var p = i ? b[i - 1].c : b[i].o;
      var tr = Math.max(b[i].h - b[i].l, Math.abs(b[i].h - p), Math.abs(b[i].l - p));
      a = i < n ? (a * i + tr) / (i + 1) : (a * (n - 1) + tr) / n;
      out.push(a);
    }
    return out;
  }
  function maxOf(a, f, t) { var m = -Infinity; for (var i = Math.max(0, f); i <= t; i++) if (a[i] > m) m = a[i]; return m; }
  function minOf(a, f, t) { var m = Infinity; for (var i = Math.max(0, f); i <= t; i++) if (a[i] < m) m = a[i]; return m; }

  function prepare(b) {
    var c = b.map(function (x) { return x.c; }), h = b.map(function (x) { return x.h; }),
        l = b.map(function (x) { return x.l; }), v = b.map(function (x) { return x.v; });
    var s = { b: b, c: c, h: h, l: l, v: v, ma20: sma(c, 20), ma60: sma(c, 60), ma120: sma(c, 120),
              rsi: rsi(c, 14), atr: atr(b, 14), v20: sma(v, 20), lows: [], highs: [] };
    s.sd20 = c.map(function (_, i) {
      if (i < 19) return null;
      var q = 0; for (var j = i - 19; j <= i; j++) q += Math.pow(c[j] - s.ma20[i], 2);
      return Math.sqrt(q / 20);
    });
    for (var i = K; i < b.length - K; i++) {
      var lo = minOf(l, i - K, i + K), hi = maxOf(h, i - K, i + K);
      if (l[i] === lo && (!s.lows.length || i - s.lows[s.lows.length - 1] > K)) s.lows.push(i);
      if (h[i] === hi && (!s.highs.length || i - s.highs[s.highs.length - 1] > K)) s.highs.push(i);
    }
    return s;
  }
  // t일에 이미 확정된 최근 저점/고점
  function known(list, t, back) { return list.filter(function (i) { return i + K <= t && i >= t - back; }); }

  function trend(s, t) {
    var c = s.c[t], a = s.ma20[t], b = s.ma60[t], b0 = s.ma60[t - 20], d = s.ma120[t];
    var slope = b / b0 - 1;
    if (c > b && a > b && slope > 0.005) return { k: b > d ? 'up+' : 'up', slope: slope };
    if (c < b && a < b && slope < -0.005) return { k: b < d ? 'dn+' : 'dn', slope: slope };
    if (a > b && slope > 0 && c <= b) return { k: 'up?', slope: slope };     // 오르던 추세가 흔들림
    if (a < b && c > a && c > b) return { k: 'dn?', slope: slope };          // 내리던 추세에서 되살아남
    return { k: 'flat', slope: slope };
  }

  // 쌍바닥(dir=1) / 쌍봉(dir=-1)
  function doublePattern(s, t, dir) {
    var piv = known(dir > 0 ? s.lows : s.highs, t, 130), P = dir > 0 ? s.l : s.h;
    var unit = s.atr[t] / s.c[t];
    var tol = Math.min(0.06, Math.max(0.025, unit * 1.2)), depthMin = Math.max(0.07, unit * 2.5);
    for (var j = piv.length - 1; j > 0; j--) for (var i = j - 1; i >= 0; i--) {
      var x = piv[i], y = piv[j], gap = y - x;
      if (gap < 12) continue; if (gap > 90) break;
      if (Math.abs(P[y] / P[x] - 1) > tol) continue;
      var edge = dir > 0 ? Math.min(P[x], P[y]) : Math.max(P[x], P[y]);
      var neck = dir > 0 ? maxOf(s.h, x, y) : minOf(s.l, x, y);
      if (dir * (neck / edge - 1) < depthMin) continue;
      // 두 점 사이에 더 깊은 곳이 있으면 쌍바닥이 아니다
      var mid = dir > 0 ? minOf(s.l, x, y) : maxOf(s.h, x, y);
      if (dir * (mid / edge - 1) < -0.005) continue;
      // 앞에 충분히 내려온(올라온) 흐름이 있어야 한다
      var before = dir > 0 ? maxOf(s.c, x - 60, x) : minOf(s.c, x - 60, x);
      if (dir * (before / edge - 1) < 0.12) continue;
      var brk = -1, dead = false;
      for (var q = y + 1; q <= t; q++) {
        if (dir * (s.c[q] / edge - 1) < -0.01) { dead = true; break; }
        if (brk < 0 && dir * (s.c[q] - neck) > 0) brk = q;
      }
      if (dead) continue;
      if (brk < 0) { if (t - y > 45) continue; return { state: 'cand', x: x, y: y, neck: neck, edge: edge }; }
      if (t - brk <= 20 && dir * (s.c[t] / neck - 1) > -0.03) return { state: 'ok', x: x, y: y, neck: neck, edge: edge, brk: brk };
    }
    return null;
  }

  // 여러 번 멈춘 가격대 묶기
  function levels(s, t) {
    var pts = known(s.lows, t, 250).map(function (i) { return { i: i, p: s.l[i] }; })
      .concat(known(s.highs, t, 250).map(function (i) { return { i: i, p: s.h[i] }; }))
      .sort(function (a, b) { return a.p - b.p; });
    var tol = Math.max(0.015, Math.min(0.03, s.atr[t] / s.c[t] * 0.7)), g = [];
    pts.forEach(function (x) {
      var last = g[g.length - 1];
      if (last && x.p / last.pts[0].p - 1 <= tol) last.pts.push(x); else g.push({ pts: [x] });
    });
    var out = g.filter(function (q) { return q.pts.length >= 2; }).map(function (q) {
      return { p: q.pts.reduce(function (a, x) { return a + x.p; }, 0) / q.pts.length, n: q.pts.length };
    });
    var c = s.c[t], sup = null, res = null;
    out.forEach(function (o) { if (o.p < c * 0.998) sup = o; else if (o.p > c * 1.002 && !res) res = o; });
    return { sup: sup, res: res };
  }

  // 거래량의 쏠림: 오른 날과 내린 날 중 어디에 거래가 몰렸나 (추정)
  function volume(s, t) {
    var up = 0, dn = 0, now = 0, prev = 0, i;
    for (i = t - 19; i <= t; i++) { now += s.v[i]; if (s.c[i] > s.c[i - 1]) up += s.v[i]; else if (s.c[i] < s.c[i - 1]) dn += s.v[i]; }
    for (i = t - 79; i <= t - 20; i++) prev += s.v[i];
    var ratio = up + dn ? up / (up + dn) : 0.5, grow = prev ? (now / 20) / (prev / 60) : 1;
    var ret = s.c[t] / s.c[t - 20] - 1, hi = maxOf(s.h, t - 249, t), lo = minOf(s.l, t - 249, t);
    var pos = hi > lo ? (s.c[t] - lo) / (hi - lo) : 0.5;
    var calm = Math.abs(ret) < Math.max(0.05, s.atr[t] / s.c[t] * 2);
    var k = null;
    if (calm && grow >= 1.1 && ratio >= 0.6 && pos <= 0.6) k = 'acc';
    if (calm && grow >= 1.1 && ratio <= 0.4 && pos >= 0.6) k = 'dis';
    return { k: k, ratio: ratio, grow: grow, ret: ret, pos: pos, calm: calm, hi: hi, lo: lo };
  }

  function breakout(s, t) {
    for (var q = t; q > t - 10; q--) {
      var hi = maxOf(s.h, q - 60, q - 1);
      if (s.c[q] > hi && s.c[q - 1] <= hi && s.v[q] >= 1.5 * s.v20[q - 1] && s.c[t] > hi * 0.98) return { p: hi, i: q, x: s.v[q] / s.v20[q - 1] };
    }
    return null;
  }
  function breakdown(s, t) {
    for (var q = t; q > t - 10; q--) {
      var lo = minOf(s.l, q - 60, q - 1);
      if (s.c[q] < lo && s.c[q - 1] >= lo && s.c[t] < lo * 1.02) return { p: lo, i: q };
    }
    return null;
  }
  function cross(s, t) {
    for (var q = t; q > t - 10; q--) {
      var a = s.ma20[q] - s.ma60[q], b = s.ma20[q - 1] - s.ma60[q - 1];
      if (a > 0 && b <= 0) return s.ma20[t] > s.ma60[t] ? { k: 'gold', i: q } : null;
      if (a < 0 && b >= 0) return s.ma20[t] < s.ma60[t] ? { k: 'dead', i: q } : null;
    }
    return null;
  }

  function stateAt(s, t) {
    var r = { t: t, trend: trend(s, t), db: doublePattern(s, t, 1), dt: doublePattern(s, t, -1),
              vol: volume(s, t), bo: breakout(s, t), bd: breakdown(s, t), cross: cross(s, t), rsi: s.rsi[t] };
    r.bb = s.sd20[t] ? (s.c[t] - s.ma20[t]) / (2 * s.sd20[t]) : 0;    // ±1 = 밴드 끝
    r.hot = r.rsi >= 70 ? 'hot' : r.rsi <= 30 ? 'cold' : null;
    // 쌍바닥·쌍봉이 함께 잡히면 확정된 쪽, 같으면 더 최근 것만
    if (r.db && r.dt) {
      var a = r.db.state === 'ok', b = r.dt.state === 'ok';
      if (a !== b) { if (a) r.dt = null; else r.db = null; }
      else if (r.db.y >= r.dt.y) r.dt = null; else r.db = null;
    }
    r.phase = phase(r);
    return r;
  }
  function phase(r) {
    var k = r.trend.k, up = k === 'up' || k === 'up+', dn = k === 'dn' || k === 'dn+';
    if (r.db && r.db.state === 'ok') return 'dbOk';
    if (r.dt && r.dt.state === 'ok') return 'dtOk';
    if (r.bo) return 'break';
    if (r.bd) return 'fall';
    // 후보 단계는 추세와 어긋나지 않을 때만 제목으로 쓴다 (근거 목록에는 항상 나온다)
    if (r.db && !up) return 'dbCand';
    if (r.dt && !dn && !(k === 'up+' && r.hot === 'hot')) return 'dtCand';
    if (up) return r.hot === 'hot' ? 'upHot' : r.vol.ret < -0.03 ? 'upRest' : 'up';
    if (dn) return r.hot === 'cold' ? 'dnCold' : r.vol.ret > 0.03 ? 'dnBounce' : 'dn';
    if (k === 'up?') return 'shake';
    if (k === 'dn?') return 'revive';
    if (r.vol.k === 'acc') return 'acc';
    if (r.vol.k === 'dis') return 'dis';
    return 'flat';
  }

  var SIG = {
    dbOk: function (r) { return r.db && r.db.state === 'ok'; },
    dbCand: function (r) { return r.db && r.db.state === 'cand'; },
    dtOk: function (r) { return r.dt && r.dt.state === 'ok'; },
    dtCand: function (r) { return r.dt && r.dt.state === 'cand'; },
    bo: function (r) { return !!r.bo; }, bd: function (r) { return !!r.bd; },
    gold: function (r) { return r.cross && r.cross.k === 'gold'; },
    dead: function (r) { return r.cross && r.cross.k === 'dead'; },
    hot: function (r) { return r.hot === 'hot'; }, cold: function (r) { return r.hot === 'cold'; },
    acc: function (r) { return r.vol.k === 'acc'; }, dis: function (r) { return r.vol.k === 'dis'; }
  };

  function stat(s, idx, n) {
    var a = [];
    idx.forEach(function (i) { if (i + n < s.c.length) a.push(s.c[i + n] / s.c[i] - 1); });
    a.sort(function (x, y) { return x - y; });
    var m = a.length >> 1;
    return { n: a.length, win: a.filter(function (x) { return x > 0; }).length,
             med: a.length ? (a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2) : null };
  }
  // 신호가 새로 켜진 날만 센다. 한 번 세면 20거래일 동안 다시 세지 않는다
  function starts(states, test) {
    var out = [], prev = true, last = -99;
    states.forEach(function (r) {
      var on = !!test(r);
      if (on && !prev && r.t - last >= 20) { out.push(r.t); last = r.t; }
      prev = on;
    });
    return out;
  }

  // 1~2일 만에 되돌아간 흔들림은 앞 구간에 합친다. 지금 구간(0번)은 짧아도 남긴다
  function settle(runs) {
    var out = [];
    for (var i = runs.length - 1; i >= 0; i--) {
      var r = runs[i], z = out[0];
      if (z && (z.phase === r.phase || (i > 0 && r.to - r.from < 2))) z.to = r.to;
      else out.unshift({ phase: r.phase, from: r.from, to: r.to });
    }
    return out;
  }

  function analyze(bars) {
    if (bars.length < MIN_BARS) return { short: true, n: bars.length };
    var s = prepare(bars), T = bars.length - 1, states = [];
    for (var t = MIN_BARS - 1; t <= T; t++) states.push(stateAt(s, t));
    var now = states[states.length - 1], all = states.map(function (r) { return r.t; });
    var test = {};
    Object.keys(SIG).forEach(function (k) {
      var ix = starts(states, SIG[k]);
      test[k] = { m1: stat(s, ix, 20), m3: stat(s, ix, 60) };
    });
    var ph = starts(states, function (r) { return r.phase === now.phase; });
    // 판세가 이어진 구간들 (최근 것이 앞). from·to는 봉 번호
    var runs = [];
    states.forEach(function (r) {
      var z = runs[0];
      if (z && z.phase === r.phase) z.to = r.t; else runs.unshift({ phase: r.phase, from: r.t, to: r.t });
    });
    return { s: s, now: now, runs: settle(runs), lv: levels(s, T), test: test, phase: { m1: stat(s, ph, 20), m3: stat(s, ph, 60) },
             base: { m1: stat(s, all, 20), m3: stat(s, all, 60) }, sig: SIG };
  }

  // 야후 응답 → 봉. 한국 종목은 당일 종가가 비어 오는 일이 있어 현재가로 채운다
  function fromYahoo(res) {
    var m = res.meta, q = res.indicators.quote[0], off = m.gmtoffset || 0, out = [];
    var day = function (x) { return new Date((x + off) * 1000).toISOString().slice(0, 10); };
    (res.timestamp || []).forEach(function (x, i) {
      var c = q.close[i], o = q.open[i], h = q.high[i], l = q.low[i], v = q.volume[i];
      if (c == null && day(x) === day(m.regularMarketTime)) {
        c = m.regularMarketPrice; o = o || c; v = v || m.regularMarketVolume;
        h = Math.max(h || c, m.regularMarketDayHigh || c, c); l = Math.min(l || c, m.regularMarketDayLow || c, c);
      }
      if (!(c > 0 && v > 0)) return;                       // 거래정지일 제외
      o = o > 0 ? o : c; h = Math.max(h || c, o, c); l = Math.min(l > 0 ? l : c, o, c);
      var b = { d: day(x), o: o, h: h, l: l, c: c, v: v };
      if (out.length && out[out.length - 1].d === b.d) out[out.length - 1] = b; else out.push(b);
    });
    return out;
  }

  var api = { analyze: analyze, prepare: prepare, stateAt: stateAt, levels: levels, fromYahoo: fromYahoo, MIN_BARS: MIN_BARS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ChartEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
