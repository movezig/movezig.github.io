(function () {
  'use strict';
  // Both values are public by design. The database only answers signed-in members.
  var API = 'https://zttkzocdfdywvifculou.supabase.co';
  var KEY = 'sb_publishable_Odm7ReQBqXRU3-bKWR8IZA_GxERMT8b';
  var STORE = 'finance-session';
  var $ = function (id) { return document.getElementById(id); };
  var session = null, invite = null;

  /* ---------- session ---------- */
  // Kept per tab, so closing the tab signs you out.
  try { session = JSON.parse(sessionStorage.getItem(STORE)); } catch (e) {}
  function save(s) {
    session = s && { access: s.access_token, refresh: s.refresh_token, exp: Date.now() + (s.expires_in - 60) * 1000, email: (s.user && s.user.email) || (session && session.email) };
    if (session) sessionStorage.setItem(STORE, JSON.stringify(session)); else sessionStorage.removeItem(STORE);
  }
  function call(path, opts) {
    opts = opts || {};
    var h = { apikey: KEY };
    if (opts.body) h['Content-Type'] = 'application/json';
    if (opts.token) h.Authorization = 'Bearer ' + opts.token;
    return fetch(API + path, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: h, cache: 'no-store', body: opts.body && JSON.stringify(opts.body) })
      .then(function (r) {
        return r.text().then(function (t) {
          var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
          return { ok: r.ok, status: r.status, body: j };
        });
      });
  }
  function signIn(email, password) {
    return call('/auth/v1/token?grant_type=password', { body: { email: email, password: password } }).then(function (r) {
      if (r.ok) { save(r.body); return; }
      throw new Error(r.status === 429 ? 'Too many tries. Wait a minute and try again.' : r.status < 500 ? 'That email and password do not match.' : 'Sign-in is not available right now. Try again soon.');
    });
  }
  function fresh() {
    if (session && Date.now() < session.exp) return Promise.resolve(true);
    if (!session) return Promise.resolve(false);
    return call('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: session.refresh } }).then(function (r) {
      if (r.ok) { save(r.body); return true; }
      if (r.status >= 500 || r.status === 429) throw new Error('unavailable');
      save(null); return false;
    });
  }

  /* ---------- screens ---------- */
  function showAuth(message) {
    $('view').textContent = ''; $('plan').textContent = ''; $('family').textContent = '';
    closeProfile(); showUser('');
    $('nav').hidden = $('app').hidden = $('notice').hidden = true;
    $('auth').hidden = false;
    $('auth-title').textContent = invite ? 'Set your password' : 'Sign in';
    $('auth-help').textContent = invite ? 'Use at least 12 characters. This link works once.' : '';
    $('auth-help').hidden = !invite;
    $('email-row').hidden = !!invite;
    $('confirm-row').hidden = !invite;
    $('password').autocomplete = invite ? 'new-password' : 'current-password';
    $('auth-submit').textContent = invite ? 'Save and sign in' : 'Sign in';
    $('auth-error').textContent = message || '';
    $(invite ? 'password' : 'email').focus();
  }
  function notice(text) {
    $('auth').hidden = $('app').hidden = true;
    $('notice').textContent = text; $('notice').hidden = false;
  }
  function load() {
    notice('Loading…');
    return fresh().then(function (ok) {
      if (!ok) return showAuth();
      return call('/rest/v1/dashboard_docs?select=key,data', { token: session.access }).then(function (r) {
        if (r.status === 401) { save(null); return showAuth('Your session ended. Sign in again.'); }
        if (!r.ok) throw new Error('unavailable');
        var docs = {}; r.body.forEach(function (d) { docs[d.key] = d.data; });
        $('nav').hidden = false; $('family').textContent = (docs.view && docs.view.family) || '';
        whoAmI();
        if (!docs.view || !docs.plan) return notice('This account cannot see the dashboard.');
        renderView(docs.view); renderPlan(docs.plan);
        $('notice').hidden = $('auth').hidden = true; $('app').hidden = false;
      });
    }).catch(function () {
      $('nav').hidden = false; notice('Could not load the dashboard. Check your connection and reload the page.');
    });
  }

  $('auth-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var pw = $('password').value, err = $('auth-error'), btn = $('auth-submit'), job;
    err.textContent = '';
    if (invite) {
      if (pw.length < 12) { err.textContent = 'Use at least 12 characters.'; return; }
      if (pw !== $('confirm').value) { err.textContent = 'The two passwords do not match.'; return; }
      job = call('/functions/v1/set-password', { body: { token: invite, password: pw } }).then(function (r) {
        if (!r.ok) throw new Error((r.body && r.body.error) || 'Something went wrong. Try again.');
        invite = null;
        $('email').value = r.body.email;
        return signIn(r.body.email, pw);
      });
    } else {
      if (!$('email').value.trim() || !pw) { err.textContent = 'Enter your email and password.'; return; }
      job = signIn($('email').value.trim(), pw);
    }
    btn.disabled = true;
    job.then(function () { $('password').value = $('confirm').value = ''; return load(); })
      .catch(function (x) { var m = x instanceof TypeError ? 'No connection. Try again.' : x.message; if (invite) err.textContent = m; else showAuth(m); })
      .then(function () { btn.disabled = false; });
  });
  $('signout').addEventListener('click', function () {
    var t = session && session.access;
    save(null); showAuth();
    if (t) call('/auth/v1/logout?scope=local', { body: {}, token: t }).catch(function () {});
  });

  /* ---------- profile ---------- */
  var modal = null;
  function showUser(id) {
    document.querySelectorAll('.user-id').forEach(function (n) { n.textContent = id; });
    document.querySelector('.user-id-field').value = id;
  }
  function whoAmI() {
    if (session.email) return showUser(session.email);
    call('/auth/v1/user', { token: session.access }).then(function (r) {
      if (!r.ok || !session) return;
      session.email = r.body.email; sessionStorage.setItem(STORE, JSON.stringify(session)); showUser(session.email);
    }).catch(function () {});
  }
  function resetProfile() {
    $('pw-form').reset(); $('pw-fields').hidden = true; $('pw-show').hidden = false;
    $('pw-error').textContent = $('pw-done').textContent = '';
    document.querySelector('.user-id-field').value = (session && session.email) || '';
  }
  function closeProfile() { resetProfile(); if (modal) modal.hide(); }
  $('profile-open').addEventListener('click', function () {
    resetProfile();
    bootstrap.Dropdown.getOrCreateInstance(document.querySelector('.gear')).hide();
    modal = bootstrap.Modal.getOrCreateInstance($('profile')); modal.show();
  });
  $('profile').addEventListener('hidden.bs.modal', resetProfile);
  $('pw-show').addEventListener('click', function () {
    $('pw-show').hidden = true; $('pw-fields').hidden = false; $('pw-done').textContent = ''; $('pw-old').focus();
  });
  $('pw-form').addEventListener('submit', function (e) {
    e.preventDefault();
    if ($('pw-fields').hidden || !session || !session.email) return;
    var old = $('pw-old').value, pw = $('pw-new').value, err = $('pw-error'), btn = $('pw-save');
    err.textContent = '';
    if (!old) { err.textContent = 'Enter your current password.'; return; }
    if (pw.length < 12) { err.textContent = 'Use at least 12 characters.'; return; }
    if (new TextEncoder().encode(pw).length > 72) { err.textContent = 'Use 72 characters or fewer.'; return; }
    if (pw !== $('pw-again').value) { err.textContent = 'The two new passwords do not match.'; return; }
    if (pw === old) { err.textContent = 'Choose a password you are not using now.'; return; }
    btn.disabled = true;
    // Signing in again proves the current password before anything changes.
    call('/auth/v1/token?grant_type=password', { body: { email: session.email, password: old } }).then(function (r) {
      if (r.status === 429) throw new Error('Too many tries. Wait a minute and try again.');
      if (r.status >= 500) throw new Error('Could not save right now. Try again soon.');
      if (!r.ok) throw new Error('That is not your current password.');
      save(r.body);
      return call('/auth/v1/user', { method: 'PUT', body: { password: pw }, token: session.access });
    }).then(function (r) {
      if (!r.ok) throw new Error('That password was not accepted. Try another.');
      resetProfile(); $('pw-done').textContent = 'Your password is changed.';
    }).catch(function (x) { err.textContent = x instanceof TypeError ? 'No connection. Try again.' : x.message; })
      .then(function () { btn.disabled = false; });
  });

  var dark = $('dark'), root = document.documentElement;
  dark.checked = root.getAttribute('data-bs-theme') === 'dark';
  dark.addEventListener('change', function () {
    var t = dark.checked ? 'dark' : 'light';
    root.setAttribute('data-bs-theme', t);
    try { localStorage.setItem('finance-theme', t); } catch (e) {}
  });

  /* ---------- rendering ---------- */
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function usd(n) { return (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'); }
  function cell(v) { return typeof v === 'number' ? usd(v) : esc(v); }
  function sub(s) { return s ? '<span class="sub">' + esc(s) + '</span>' : ''; }
  function sum(a, f) { return a.reduce(function (t, x) { return t + f(x); }, 0); }
  function card(title, total, inner, foot) {
    return '<section class="card"><div class="hd"><h2>' + esc(title) + '</h2>' + (total == null ? '' : '<span class="total">' + cell(total) + '</span>') + '</div>' + inner + (foot ? '<div class="ft">' + esc(foot) + '</div>' : '') + '</section>';
  }
  // rows: [{name, sub, cells:[...], sum}]
  function table(cols, rows) {
    return '<table class="t">' + (cols ? '<thead><tr>' + cols.map(function (c, i) { return '<th' + (i ? ' class="n"' : '') + '>' + esc(c) + '</th>'; }).join('') + '</tr></thead>' : '') +
      '<tbody>' + rows.map(function (r) {
        return '<tr' + (r.sum ? ' class="sum"' : '') + '><td>' + esc(r.name) + sub(r.sub) + '</td>' + r.cells.map(function (c) { return '<td class="n">' + cell(c) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table>';
  }
  function donut(items, center, extra) {
    var T = sum(items, function (d) { return d.value; }), a = -Math.PI / 2, R = 64, r = 40, p = '';
    var at = function (rad, t) { return (66 + rad * Math.cos(t)).toFixed(2) + ' ' + (66 + rad * Math.sin(t)).toFixed(2); };
    var pct = function (v) { var x = v / T * 100; return (x < 10 ? x.toFixed(1) : Math.round(x)) + '%'; };
    items.forEach(function (d) {
      var b = a + d.value / T * 2 * Math.PI, big = b - a > Math.PI ? 1 : 0;
      p += '<path data-tip="' + esc(d.name + ' ' + pct(d.value)) + '" style="fill:var(--s' + (+d.slot) + ')" d="M' + at(R, a) + 'A' + R + ' ' + R + ' 0 ' + big + ' 1 ' + at(R, b) + 'L' + at(r, b) + 'A' + r + ' ' + r + ' 0 ' + big + ' 0 ' + at(r, a) + 'Z"/>';
      a = b;
    });
    return '<div class="mix"><svg viewBox="0 0 132 132" role="img" aria-label="' + esc(center) + ' mix">' + p + '<text x="66" y="71">' + esc(center) + '</text></svg><table><tbody>' +
      items.map(function (d) {
        return '<tr><td class="first"><span class="sw" style="background:var(--s' + (+d.slot) + ')"></span>' + esc(d.name) + '</td>' + (extra ? extra(d) : '') + '<td class="n">' + pct(d.value) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function renderView(v) {
    var cash = v.cash.rows, accts = v.accounts.rows;
    var worth = sum(v.mix, function (d) { return d.value; });
    $('view').innerHTML = '<div class="cols">' +
      '<section class="card"><div class="bd"><div class="d-flex justify-content-between align-items-start mb-2"><div><span class="sub">Net worth</span><div class="hero">' + usd(worth) + '</div></div><span class="sub text-end">As of<br>' + esc(v.as_of) + '</span></div>' + donut(v.mix, 'Today') + '</div></section>' +
      card('Accounts', sum(accts, function (r) { return r.value; }), table(null, accts.map(function (r) { return { name: r.name, sub: r.sub, cells: [r.value] }; }))) +
      card('Property', null, table(['', 'Value', 'Equity'], v.property.rows.map(function (r) { return { name: r.name, sub: r.sub, cells: [r.value, r.equity] }; }))) +
      card('Loans', null, table(['', 'Balance', 'Rate', 'Monthly'], v.loans.rows.map(function (r) { return { name: r.name, sub: r.sub, cells: [r.balance, r.rate, r.monthly] }; })), v.loans.note) +
      card('Monthly cash flow', null, table(null, cash.map(function (r) { return { name: r.name, sub: r.sub, cells: [r.value] }; }).concat([{ name: 'Left over', cells: [sum(cash, function (r) { return r.value; })], sum: true }])), v.cash.note) +
      '</div>' + (v.note ? '<p class="sub px-1 mb-0">' + esc(v.note) + '</p>' : '');
  }

  function renderPlan(p) {
    var top = Math.max.apply(null, [].concat.apply([], p.steps.map(function (s) { return (s.lines || []).map(function (l) { return l.value; }); })));
    var steps = p.steps.map(function (s) {
      return '<div class="step"><div class="when">' + esc(s.when) + '</div><div class="row1"><span>' + esc(s.title) + '</span>' + (s.value ? '<span>' + usd(s.value) + '</span>' : '') + '</div>' + sub(s.sub) +
        (s.lines || []).map(function (l) { return '<div class="line"><span>' + esc(l.name) + '</span><div><div class="bar" style="width:' + (l.value / top * 100).toFixed(1) + '%"></div></div><span class="n">' + usd(l.value) + '</span></div>'; }).join('') + '</div>';
    }).join('');

    var all = [].concat.apply([], p.scenarios.rows.map(function (r) { return [r.today, r.target]; }));
    var lo = Math.min.apply(null, all.concat(0)), hi = Math.max.apply(null, all.concat(0)), pad = (hi - lo) * 0.17;
    lo -= pad * 1.5; hi += pad * 1.6;
    var x = function (n) { return (n - lo) / (hi - lo) * 100; };
    var bar = function (n, y, color, tip) {
      var l = x(Math.min(0, n)), w = Math.abs(x(n) - x(0)), txt = (n < 0 ? '−$' : '+$') + Math.abs(n) + 'K';
      return '<div class="b" data-tip="' + esc(tip + ' ' + txt) + '" style="top:' + y + 'px;left:' + l + '%;width:' + w + '%;background:' + color + ';border-radius:' + (n < 0 ? '3px 0 0 3px' : '0 3px 3px 0') + '"></div>' +
        '<span class="v" style="top:' + y + 'px;' + (n < 0 ? 'right:' + (100 - l) : 'left:' + (l + w)) + '%">' + txt + '</span>';
    };
    var sc = '<div class="bd"><div class="key"><span><span class="sw" style="background:var(--muted-bar)"></span>Today’s mix</span><span><span class="sw" style="background:var(--s1)"></span>Target mix</span></div>' +
      p.scenarios.rows.map(function (r) {
        return '<div class="sc"><span>' + esc(r.name) + '</span><div class="plot"><div class="zero" style="left:' + x(0) + '%"></div>' + bar(r.today, 1, 'var(--muted-bar)', r.name + ', today’s mix:') + bar(r.target, 14, 'var(--s1)', r.name + ', target mix:') + '</div></div>';
      }).join('') + '</div>';

    $('plan').innerHTML = '<div class="tiles">' + p.tiles.map(function (t) { return '<div class="card tile"><span class="sub">' + esc(t.label) + '</span><b>' + esc(t.value) + '</b>' + sub(t.sub) + '</div>'; }).join('') + '</div>' +
      '<div class="cols">' +
      card(p.target.title, null, '<div class="bd">' + donut(p.target.mix, 'Target', function (d) {
        return '<td class="n">' + usd(d.value) + '</td>';
      }) + '</div>', p.target.note) +
      card('How we get there', null, steps, p.steps_note) +
      card(p.scenarios.title, null, sc, p.scenarios.note) +
      card('What stays the same', null, table(null, p.keep.map(function (k) { return { name: k.name, sub: k.sub, cells: [] }; }))) +
      card('What would change the plan', null, table(null, p.triggers.map(function (k) { return { name: k.name, sub: k.sub, cells: [] }; }))) +
      '</div>' + (p.note ? '<p class="sub px-1 mb-0">' + esc(p.note) + '</p>' : '');
  }

  var tip = $('tip');
  function showTip(e) {
    var t = e.target.closest && e.target.closest('[data-tip]');
    tip.hidden = !t; if (!t) return;
    tip.textContent = t.getAttribute('data-tip');
    tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 6) + 'px';
    tip.style.top = (e.clientY - 30) + 'px';
  }
  document.addEventListener('pointermove', showTip);
  document.addEventListener('pointerdown', showTip);

  /* ---------- start ---------- */
  function start() {
    var m = /^#invite=([0-9a-f]{64})$/.exec(location.hash);
    if (m) { invite = m[1]; history.replaceState(null, '', location.pathname); save(null); showAuth(); return true; }
    return false;
  }
  addEventListener('hashchange', start);
  if (!start()) { if (session) load(); else showAuth(); }
})();
