(function () {
  var COLORS = { red: '#ef4444', orange: '#f59e0b', blue: '#2563eb', green: '#16a34a', purple: '#7c3aed', gray: '#6b7280' };
  var cache = null, at = 0;
  function meta() {
    if (cache && Date.now() - at < 5000) return Promise.resolve(cache);
    if (typeof window.__sjCardsMeta !== 'function') return Promise.resolve(null);
    return window.__sjCardsMeta().then(function (out) {
      cache = new Map(((out && out.data) || []).map(function (x) { return [x.code, x]; }));
      at = Date.now();
      return cache;
    }).catch(function () { return cache; });
  }
  function decorate(map) {
    if (!map || !map.size) return;
    var wrap = document.querySelector('[data-cards-table]');
    if (!wrap) return;
    var tbody = wrap.querySelector('table tbody');
    if (!tbody) return;
    var rows = [].slice.call(tbody.querySelectorAll('tr'));
    var list = [];
    rows.forEach(function (tr) {
      var codeEl = tr.querySelector('.cell-title.mono');
      var key = 'zzz';
      if (codeEl) {
        var info = map.get(codeEl.textContent.trim());
        if (info && info.label) key = 'a' + info.label;
        var badge = tr.querySelector('[data-sj-tag]');
        if (info && info.label) {
          if (!badge) {
            badge = document.createElement('span');
            badge.setAttribute('data-sj-tag', '1');
            badge.style.cssText = 'margin-left:6px;padding:1px 7px;border-radius:7px;color:#fff;font-size:11px;vertical-align:middle;white-space:nowrap';
            codeEl.after(badge);
          }
          badge.textContent = (info.pinned ? '📌 ' : '') + info.label;
          badge.style.background = COLORS[info.label_color] || COLORS.blue;
        } else if (info && info.pinned) {
          if (!badge) {
            badge = document.createElement('span');
            badge.setAttribute('data-sj-tag', '1');
            badge.style.cssText = 'margin-left:6px';
            codeEl.after(badge);
          }
          badge.textContent = '📌';
          badge.style.background = 'transparent';
        }
      }
      list.push({ tr: tr, key: key });
    });
    list.sort(function (a, b) { return a.key.localeCompare(b.key); });
    list.forEach(function (x) { tbody.appendChild(x.tr); });
  }
  setInterval(function () { meta().then(decorate).catch(function () {}); }, 1200);
})();
