/* chart-store.js — 차트 판세읽기 조회 기록 (market-chartread.html 전용)
   · 이 기기(localStorage)에 먼저 저장하고, 로그인하면 users/{uid}/chartread/{YYYY-MM} 한 문서에 한 달치를 모아 올린다
     (한 건씩 문서로 두면 1년에 읽기가 7천 번을 넘어서 월 단위로 묶음)
   · 기록: {d 봉날짜, s 종목, n 이름, p 가격, h 판세, c [오름,내림,중립], w [아래기준,위기준], l 장중, t 저장시각, y 올린 계정}
   · 같은 종목은 봉 날짜당 하나, 나중에 본 것으로 바뀐다 */
(function (root) {
  'use strict';
  var KEY = 'chartread_log', MAX = 1500;

  function create(ls) {
    var map = {}, col = null, uid = null, del = null, loaded = {};
    try { map = JSON.parse(ls.getItem(KEY)) || {}; } catch (e) { map = {}; }
    var id = function (r) { return r.d + '|' + r.s; };
    function write() {
      var keys = Object.keys(map);
      if (keys.length > MAX) keys.sort().slice(0, keys.length - MAX).forEach(function (k) { delete map[k]; });
      try { ls.setItem(KEY, JSON.stringify(map)); return true; } catch (e) { return false; }
    }
    function body(r) { var o = {}; Object.keys(r).forEach(function (k) { if (k !== 'y') o[k] = r[k]; }); return JSON.stringify(o); }
    function push(list) {
      if (!col || !list.length) return Promise.resolve(0);
      var by = {}, me = uid, c = col;
      list.forEach(function (r) { var m = r.d.slice(0, 7); (by[m] = by[m] || []).push(r); });
      return Promise.all(Object.keys(by).map(function (m) {
        var items = {}, sent = {};
        by[m].forEach(function (r) { items[id(r)] = sent[id(r)] = body(r); });
        return c.doc(m).set({ items: items }, { merge: true }).then(function () {
          // 올리는 사이에 다시 본 기록은 아직 안 올린 것으로 남긴다
          Object.keys(sent).forEach(function (k) { if (map[k] && body(map[k]) === sent[k]) map[k].y = me; });
        });
      })).then(function () { write(); return list.length; });
    }
    function pull(month) {
      if (!col) return Promise.resolve();
      var me = uid;
      return col.doc(month).get().then(function (snap) {
        if (me !== uid) return;
        var items = (snap.exists && snap.data().items) || {};
        Object.keys(map).forEach(function (k) { if (k.slice(0, 7) === month && map[k].y === me && !items[k]) delete map[k]; });
        Object.keys(items).forEach(function (k) {
          try { var r = JSON.parse(items[k]); if (!map[k] || map[k].y || map[k].t < r.t) { r.y = me; map[k] = r; } } catch (e) {}
        });
        loaded[month] = true; write();
      });
    }
    return {
      add: function (r) { map[id(r)] = r; var ok = write(); return push([r]).then(function () { return ok; }); },
      all: function () { return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.d < a.d ? -1 : b.d > a.d ? 1 : b.t - a.t; }); },
      of: function (s) { return this.all().filter(function (r) { return r.s === s; }); },
      remove: function (r) {
        var k = id(r), gone = function () { delete map[k]; write(); };
        if (!r.y) { gone(); return Promise.resolve(); }
        if (!col || r.y !== uid) return Promise.reject(new Error('login'));
        var o = { items: {} }; o.items[k] = del();
        return col.doc(r.d.slice(0, 7)).set(o, { merge: true }).then(gone);
      },
      // 로그인: 다른 계정 기록은 이 기기에서 치우고, 아직 안 올린 것을 올린 뒤 최근 달을 받는다
      login: function (u, c, delField, months) {
        uid = u; col = c; del = delField; loaded = {};
        Object.keys(map).forEach(function (k) { if (map[k].y && map[k].y !== u) delete map[k]; });
        write();
        return push(Object.keys(map).map(function (k) { return map[k]; }).filter(function (r) { return !r.y; }))
          .then(function () { return Promise.all(months.map(pull)); });
      },
      logout: function () { uid = null; col = null; },
      pull: pull, isLoaded: function (m) { return !!loaded[m]; }
    };
  }
  var api = { create: create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ChartStore = api;
})(typeof window !== 'undefined' ? window : globalThis);
