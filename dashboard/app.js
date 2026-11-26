// Token Launch Radar — the page. Reads window.RADAR_DATA (written beside this
// dashboard/ by main.ts from the same board that board.json carries) and renders
// the ranked board with filters and sorting, plus a detail view per protocol
// showing exactly how its implied value was built and its farm plan.
// No network, no framework: every byte shown comes from data.js.

(function () {
  'use strict';

  var D = window.RADAR_DATA;
  if (!D) return;
  var rows = D.rows;

  var state = {
    q: '',
    category: 'all',
    chain: 'all',
    minTvl: 0,
    watchOnly: false,
    sort: 'rank',
    dir: 1,
    slug: null,
  };

  /* ---------- formatting ---------- */

  function fmtUsd(n) {
    if (n === null || n === undefined) return '—';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }

  function fmtPct(n) {
    if (n === null || n === undefined) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }

  function fmtAge(years) {
    if (years === null || years === undefined) return 'unknown';
    if (years < 1) return Math.round(years * 12) + ' mo';
    return years.toFixed(1) + ' yrs';
  }

  function el(html) {
    var t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- masthead ---------- */

  document.getElementById('mast-meta').textContent =
    'sealed DefiLlama snapshot · as of ' + D.as_of + ' · floor ' + fmtUsd(D.floor_usd);

  var tiles = [
    [String(D.scanned), 'protocols scanned'],
    [String(D.pre_token), 'record no token'],
    [String(D.watchlist_size), 'on the house watchlist'],
    [fmtUsd(D.total_implied_usd), 'combined implied value'],
  ];
  document.getElementById('tiles').appendChild(
    el(
      '<div style="display:contents">' +
        tiles
          .map(function (t) {
            return '<div class="tile"><div class="num">' + t[0] + '</div><div class="lab">' + t[1] + '</div></div>';
          })
          .join('') +
        '</div>',
    ),
  );

  /* ---------- controls ---------- */

  var categories = [];
  var chains = [];
  rows.forEach(function (r) {
    if (r.category && categories.indexOf(r.category) < 0) categories.push(r.category);
    r.chains.forEach(function (c) {
      if (chains.indexOf(c) < 0) chains.push(c);
    });
  });
  categories.sort();
  chains.sort();

  var controls = document.getElementById('controls');
  controls.appendChild(el('<input type="search" id="f-q" placeholder="Search name or slug…" aria-label="Search">'));
  controls.appendChild(
    el(
      '<select id="f-cat" aria-label="Category"><option value="all">All categories</option>' +
        categories.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') +
        '</select>',
    ),
  );
  controls.appendChild(
    el(
      '<select id="f-chain" aria-label="Chain"><option value="all">All chains</option>' +
        chains.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') +
        '</select>',
    ),
  );
  controls.appendChild(
    el(
      '<select id="f-tvl" aria-label="Minimum TVL">' +
        '<option value="0">Any TVL</option><option value="5000000">$5M+</option>' +
        '<option value="25000000">$25M+</option><option value="50000000">$50M+ (watchlist floor)</option>' +
        '<option value="250000000">$250M+</option></select>',
    ),
  );
  controls.appendChild(
    el('<label class="check"><input type="checkbox" id="f-watch"> Watchlist only</label>'),
  );
  controls.appendChild(el('<span class="count" id="f-count"></span>'));

  var boardWrap = document.getElementById('board-wrap');
  var detailWrap = document.getElementById('detail-wrap');

  function bind(id, evt, fn) {
    document.getElementById(id).addEventListener(evt, fn);
  }
  bind('f-q', 'input', function (e) { state.q = e.target.value.toLowerCase(); renderBoard(); });
  bind('f-cat', 'change', function (e) { state.category = e.target.value; renderBoard(); });
  bind('f-chain', 'change', function (e) { state.chain = e.target.value; renderBoard(); });
  bind('f-tvl', 'change', function (e) { state.minTvl = Number(e.target.value); renderBoard(); });
  bind('f-watch', 'change', function (e) { state.watchOnly = e.target.checked; renderBoard(); });

  /* ---------- board ---------- */

  var COLUMNS = [
    ['rank', '#'],
    ['implied_value_usd', 'Implied value'],
    ['name', 'Protocol'],
    ['category', 'Category'],
    ['tvl_usd', 'TVL'],
    ['change_7d', '7d TVL'],
    ['age_years', 'Tokenless for'],
    ['multiple', 'Category ×'],
    ['farm', 'Farm plan'],
  ];

  function visibleRows() {
    var out = rows.filter(function (r) {
      if (state.watchOnly && !r.watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < state.minTvl) return false;
      if (state.q && (r.name + ' ' + r.slug).toLowerCase().indexOf(state.q) < 0) return false;
      return true;
    });
    var key = state.sort;
    out.sort(function (a, b) {
      var va = key === 'farm' ? a.cost_summary : a[key];
      var vb = key === 'farm' ? b.cost_summary : b[key];
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      if (typeof va === 'string') return state.dir * va.localeCompare(vb);
      return state.dir * (va - vb);
    });
    return out;
  }

  function renderBoard() {
    document.body.classList.remove('detail-mode');
    detailWrap.hidden = true;
    boardWrap.hidden = false;
    controls.style.display = '';
    var list = visibleRows();
    document.getElementById('f-count').textContent = list.length + ' of ' + rows.length + ' protocols';

    var head = COLUMNS.map(function (c) {
      var arrow = state.sort === c[0] ? ' <span class="dir">' + (state.dir === 1 ? '▲' : '▼') + '</span>' : '';
      return '<th data-sort="' + c[0] + '">' + c[1] + arrow + '</th>';
    }).join('');

    var body = list
      .map(function (r) {
        return (
          '<tr data-slug="' + esc(r.slug) + '"' + (r.watchlist ? ' class="is-watch"' : '') + '>' +
          '<td class="rank">' + r.rank + '</td>' +
          '<td class="value">' + fmtUsd(r.implied_value_usd) + '</td>' +
          '<td><span class="pname">' + esc(r.name) + '<span class="slug">' + esc(r.slug) + '</span></span></td>' +
          '<td>' + (r.category ? '<span class="chip">' + esc(r.category) + '</span>' : '—') +
          (r.watchlist ? ' <span class="chip watch">WATCHLIST</span>' : '') + '</td>' +
          '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
          '<td class="num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down') + '">' + fmtPct(r.change_7d) + '</td>' +
          '<td class="num">' + fmtAge(r.age_years) + '</td>' +
          '<td class="num">' + r.multiple.toFixed(2) + '×</td>' +
          '<td class="farmcell">' + esc(r.cost_summary) + ' · ' + esc(r.time_summary) + '</td>' +
          '</tr>'
        );
      })
      .join('');

    boardWrap.innerHTML =
      '<table><thead><tr>' + head + '</tr></thead><tbody>' +
      (body || '<tr><td colspan="9">No protocol matches these filters.</td></tr>') +
      '</tbody></table>';

    boardWrap.querySelectorAll('th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var key = th.getAttribute('data-sort');
        if (state.sort === key) state.dir = -state.dir;
        else {
          state.sort = key;
          state.dir = key === 'rank' || key === 'name' ? 1 : -1;
        }
        renderBoard();
      });
    });
    boardWrap.querySelectorAll('tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () {
        location.hash = '#/p/' + tr.getAttribute('data-slug');
      });
    });
  }

  /* ---------- detail ---------- */

  function renderDetail(r) {
    document.body.classList.add('detail-mode');
    boardWrap.hidden = true;
    controls.style.display = 'none';
    detailWrap.hidden = false;

    var steps = [
      ['TVL today', r.tvl_usd, r.tvl_usd],
      ['× category multiple ' + r.multiple.toFixed(2), r.tvl_usd * r.multiple, r.tvl_usd * r.multiple],
      ['× momentum ' + r.growth_factor.toFixed(2), 0, r.tvl_usd * r.multiple * r.growth_factor],
      ['× track record ' + r.age_factor.toFixed(2), 0, r.tvl_usd * r.multiple * r.growth_factor * r.age_factor],
      ['× reach ' + r.chain_factor.toFixed(2), 0, r.implied_value_usd],
    ];
    var maxLog = Math.log10(Math.max(r.implied_value_usd, 10));
    var bars = steps
      .map(function (s, i) {
        var value = s[2];
        var width = Math.max(3, (Math.log10(Math.max(value, 1)) / maxLog) * 100);
        return (
          '<div class="bar-row"><span class="bl">' + s[0] + '</span>' +
          '<span class="bar' + (i === steps.length - 1 ? ' final' : '') + '"><i style="width:' + width.toFixed(1) + '%"></i></span>' +
          '<span class="bv">' + fmtUsd(value) + '</span></div>'
        );
      })
      .join('');

    detailWrap.innerHTML =
      '<button class="backbtn" id="back">← Back to the board</button>' +
      '<div class="detail-head"><h2>' + esc(r.name) + '</h2>' +
      '<div class="sub">rank #' + r.rank + ' of ' + rows.length + ' · ' + esc(r.category || 'uncategorised') + ' · ' +
      esc(r.chains.join(', ')) + (r.watchlist ? ' · <span class="chip watch">WATCHLIST</span>' : '') + '</div></div>' +
      '<div class="statgrid">' +
      '<div class="tile"><div class="num green">' + fmtUsd(r.implied_value_usd) + '</div><div class="lab">implied launch value</div></div>' +
      '<div class="tile"><div class="num">' + fmtUsd(r.tvl_usd) + '</div><div class="lab">TVL in the snapshot</div></div>' +
      '<div class="tile"><div class="num">' + fmtPct(r.change_7d) + '</div><div class="lab">TVL change, 7 days</div></div>' +
      '<div class="tile"><div class="num">' + fmtAge(r.age_years) + '</div><div class="lab">with no token recorded</div></div>' +
      '<div class="tile"><div class="num">' + r.chains.length + '</div><div class="lab">chains carrying its TVL</div></div>' +
      '</div>' +
      '<section class="build"><h3>How this value is built</h3>' + bars +
      '<p class="method-note">The category multiple is the median market-cap ÷ TVL of traded ' + esc(r.category || 'uncategorised') +
      ' protocols in the same snapshot, shrunk toward the all-market median (' + D.global_multiple.toFixed(2) + '×) and clamped to 0.05–3×. ' +
      'Momentum reads its 7-day TVL change, track record its tokenless years, reach its chain count. Same formula for every row — open another protocol and compare.</p></section>' +
      '<section class="plan"><h3>Farm plan</h3>' +
      '<div class="meta"><span class="chip">Cost: ' + esc(r.cost_summary) + '</span><span class="chip">Time: ' + esc(r.time_summary) + '</span></div>' +
      '<ol>' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></section>';

    document.getElementById('back').addEventListener('click', function () {
      location.hash = '#/';
    });
    window.scrollTo(0, 0);
  }

  /* ---------- routing (hash drives the screenshots as well) ---------- */

  function route() {
    var hash = location.hash || '#/';
    var detail = hash.match(/^#\/p\/(.+)$/);
    if (detail) {
      var found = null;
      rows.forEach(function (r) { if (r.slug === detail[1]) found = r; });
      if (found) {
        renderDetail(found);
        return;
      }
    }
    if (hash === '#/watchlist') {
      state.watchOnly = true;
      document.getElementById('f-watch').checked = true;
    }
    var cat = hash.match(/^#\/cat\/(.+)$/);
    if (cat) {
      state.category = decodeURIComponent(cat[1]);
      document.getElementById('f-cat').value = state.category;
    }
    renderBoard();
  }

  window.addEventListener('hashchange', route);
  route();
})();
