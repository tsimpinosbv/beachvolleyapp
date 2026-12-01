/* Βιβλιοθήκη Κανονισμών — λογική οθόνης.
   Εξαρτάται από: vendor/supabase.js, config.js, synonyms.js, search.js */
(function () {
  'use strict';
  var C = window.LIB_CONFIG || {};
  var S = window.LibSearch;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = S.escapeHtml;

  var SOURCES = { eope: 'ΕΟΠΕ', odbe: 'ΟΔΒΕ', sydpeaaa: 'ΣΥΔΠΕΑΑΑ', sydpedap: 'ΣΥΔΠΕΔΑΠ', cev: 'CEV', fivb: 'FIVB' };
  var SOURCE_ORDER = ['fivb', 'cev', 'eope', 'odbe', 'sydpeaaa', 'sydpedap'];
  var TYPES = {
    rules: 'Κανονισμοί παιχνιδιού', casebook: 'Casebook', guidelines: 'Guidelines & οδηγίες',
    challenge: 'Challenge / Video check', referees: 'Διαιτησία', competitions: 'Διοργανώσεις',
    supervisors: 'Supervisors'
  };
  var TYPE_ORDER = ['rules', 'casebook', 'guidelines', 'challenge', 'referees', 'competitions', 'supervisors'];
  var SPORT_TYPES = { volley: ['rules', 'casebook', 'guidelines', 'challenge', 'referees'], beach: TYPE_ORDER };
  var CORE = { rules: 1, casebook: 1, guidelines: 1, challenge: 1 };

  var st = {
    sb: null, user: null, profile: null, docs: [], byId: {}, run: null,
    sport: lsGet('lib_sport') || 'beach', source: '', type: '', q: '', results: null, busy: false,
    showOld: false, importDay: 0
  };
  var syn = S.prepareSynonyms(window.LIB_SYNONYMS || []);
  var app = $('#libApp');

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* */ } }
  function fmtDate(s) {
    if (!s) return '';
    var d = new Date(s);
    return d.toLocaleDateString('el-GR', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function daysAgo(s) { return s ? (Date.now() - new Date(s).getTime()) / 864e5 : 1e9; }
  function toast(msg) {
    var t = $('#libToast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  // ------------------------------------------------------------------ εκκίνηση
  function boot() {
    if (!window.supabase || !C.SUPABASE_URL || /ΒΑΛΕ/.test(C.SUPABASE_URL)) {
      app.innerHTML = '<div class="lib-card lib-warn"><b>Η βιβλιοθήκη δεν έχει ρυθμιστεί ακόμα.</b><br>' +
        'Συμπλήρωσε το <code>library/config.js</code> με τα στοιχεία του Supabase (δες τις οδηγίες εγκατάστασης).</div>';
      return;
    }
    st.sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce',
              storageKey: 'lib-auth' }
    });
    st.sb.auth.onAuthStateChange(function (_ev, session) {
      var u = session ? session.user : null;
      if ((u && u.id) === (st.user && st.user.id) && st.profile) return;
      st.user = u;
      setTimeout(afterAuth, 0);
    });
  }

  async function afterAuth() {
    renderUserBox();
    if (!st.user) { st.profile = null; renderLogin(); return; }
    app.innerHTML = '<div class="lib-loading">Φόρτωση…</div>';
    var r = await st.sb.rpc('ensure_profile');
    if (r.error) { app.innerHTML = '<div class="lib-card lib-warn">Σφάλμα: ' + esc(r.error.message) + '</div>'; return; }
    st.profile = r.data;
    if (!st.profile || !st.profile.approved) { renderPending(); return; }
    st.sb.rpc('touch_profile').then(function () {}, function () {});
    await loadData();
    render();
  }

  async function loadData() {
    var r = await st.sb.from('documents')
      .select('id,source,sport,doc_type,title,url,lang,year,file_type,n_pages,has_text,updated_at,first_seen')
      .eq('active', true).limit(2000);
    if (r.error) { app.innerHTML = '<div class="lib-card lib-warn">Σφάλμα: ' + esc(r.error.message) + '</div>'; throw r.error; }
    st.docs = r.data || [];
    st.byId = {};
    st.docs.forEach(function (d) { st.byId[d.id] = d; });
    st.importDay = st.docs.reduce(function (m, d) { var t = new Date(d.first_seen).getTime(); return t < m ? t : m; }, Date.now());
    var run = await st.sb.from('runs').select('finished_at,ok,summary').not('finished_at', 'is', null)
      .order('id', { ascending: false }).limit(1);
    st.run = run.data && run.data[0];
  }

  // ------------------------------------------------------------------ είσοδος
  function renderUserBox() {
    var box = $('#libUser');
    if (!st.user) { box.innerHTML = ''; return; }
    var name = (st.user.user_metadata && (st.user.user_metadata.full_name || st.user.user_metadata.name)) || st.user.email;
    box.innerHTML = '<span class="lib-me">' + esc(name) + '</span><button class="lib-link" id="libOut">Αποσύνδεση</button>';
    $('#libOut').onclick = function () { st.sb.auth.signOut(); };
  }

  function renderLogin() {
    app.innerHTML =
      '<div class="lib-card lib-center">' +
      '<p class="lib-lead">Οι κανονισμοί και τα έγγραφα διαιτησίας είναι διαθέσιμα μετά από είσοδο.</p>' +
      '<button class="lib-btn lib-google" id="libLogin">' +
      '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.2-.1-2.3-.4-3.5z"/></svg>' +
      'Σύνδεση με Google</button>' +
      '<p class="lib-small" id="libLoginNote">Αρκεί ένας λογαριασμός Google (Gmail).</p></div>';
    st.sb.rpc('get_auto_approve').then(function (r) {
      if (r && r.data === false) { var n = $('#libLoginNote'); if (n) n.textContent = 'Την πρώτη φορά ο διαχειριστής πρέπει να εγκρίνει τον λογαριασμό σου.'; }
    }, function () {});
    $('#libLogin').onclick = function () {
      st.sb.auth.signInWithOAuth({ provider: 'google',
        options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } });
    };
  }

  function renderPending() {
    app.innerHTML = '<div class="lib-card lib-center"><h2>Αναμονή έγκρισης</h2>' +
      '<p>Ο λογαριασμός <b>' + esc(st.user.email) + '</b> καταχωρίστηκε. Μόλις τον εγκρίνει ο διαχειριστής, ' +
      'ανανέωσε τη σελίδα.</p><button class="lib-btn" onclick="location.reload()">Ανανέωση</button></div>';
  }

  // ------------------------------------------------------------------ κύρια οθόνη
  function render() {
    var types = SPORT_TYPES[st.sport];
    var srcCounts = {};
    st.docs.forEach(function (d) { if (inSport(d)) srcCounts[d.source] = (srcCounts[d.source] || 0) + 1; });

    app.innerHTML =
      '<div class="lib-seg" role="tablist">' +
        segBtn('volley', 'Volleyball') + segBtn('beach', 'Beach Volleyball') +
      '</div>' +
      '<form class="lib-search" id="libForm" role="search">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
        '<input id="libQ" type="search" enterkeyhint="search" autocomplete="off" placeholder="Αναζήτηση μέσα στα έγγραφα… π.χ. κλήρωση, αντένα, «τεχνικό τάιμ άουτ»" value="' + esc(st.q) + '">' +
        '<button class="lib-btn" type="submit">Αναζήτηση</button>' +
      '</form>' +
      '<div class="lib-chips" aria-label="Φορέας">' + chip('source', '', 'Όλοι οι φορείς') +
        SOURCE_ORDER.filter(function (s) { return srcCounts[s]; }).map(function (s) {
          return chip('source', s, SOURCES[s] + ' <span>' + srcCounts[s] + '</span>');
        }).join('') + '</div>' +
      '<div class="lib-chips" aria-label="Είδος">' + chip('type', '', 'Όλα τα είδη') +
        types.map(function (t) { return chip('type', t, TYPES[t]); }).join('') + '</div>' +
      '<div id="libBody"></div>' +
      '<div class="lib-foot" id="libFoot"></div>';

    app.querySelectorAll('[data-sport]').forEach(function (b) {
      b.onclick = function () { st.sport = b.dataset.sport; lsSet('lib_sport', st.sport);
        if (st.type && SPORT_TYPES[st.sport].indexOf(st.type) < 0) st.type = '';
        render(); if (st.q) doSearch(); };
    });
    app.querySelectorAll('[data-f]').forEach(function (b) {
      b.onclick = function () { st[b.dataset.f] = b.dataset.v; render(); if (st.q) doSearch(); };
    });
    $('#libForm').onsubmit = function (e) { e.preventDefault(); st.q = $('#libQ').value.trim(); doSearch(); };
    $('#libQ').addEventListener('search', function () { if (!this.value) { st.q = ''; st.results = null; renderBody(); } });
    renderBody();
    renderFoot();
  }

  function segBtn(v, label) {
    return '<button role="tab" aria-selected="' + (st.sport === v) + '" class="' + (st.sport === v ? 'on' : '') +
      '" data-sport="' + v + '">' + label + '</button>';
  }
  function chip(f, v, label) {
    return '<button class="lib-chip' + (st[f] === v ? ' on' : '') + '" data-f="' + f + '" data-v="' + v + '">' + label + '</button>';
  }
  function inSport(d) { return d.sport === st.sport || d.sport === 'both'; }
  function visible(d) {
    return inSport(d) && (!st.source || d.source === st.source) && (!st.type || d.doc_type === st.type) &&
      SPORT_TYPES[st.sport].indexOf(d.doc_type) >= 0;
  }

  function renderBody() {
    var body = $('#libBody');
    if (!body) return;
    if (st.q) { renderResults(body); return; }
    var all = st.docs.filter(visible);
    var hidden = all.filter(isOld), docs = st.showOld ? all : all.filter(function (d) { return !isOld(d); });
    var oldBtn = hidden.length ? '<div class="lib-oldbar"><button class="lib-btn lib-ghost" id="libOld">' +
      (st.showOld ? 'Απόκρυψη παλαιότερων εκδόσεων' : 'Εμφάνιση παλαιότερων εκδόσεων (' + hidden.length + ')') + '</button></div>' : '';
    if (!docs.length) {
      body.innerHTML = '<div class="lib-empty">' + (hidden.length
        ? 'Με αυτά τα φίλτρα υπάρχουν μόνο παλαιότερες εκδόσεις — η νεότερη είναι σε άλλον φορέα.'
        : 'Δεν υπάρχουν έγγραφα με αυτά τα φίλτρα.') + '</div>' + oldBtn;
      bindOld(); return;
    }
    var html = '';
    SPORT_TYPES[st.sport].forEach(function (t) {
      var list = docs.filter(function (d) { return d.doc_type === t; });
      if (!list.length) return;
      list.sort(function (a, b) {
        return (SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source)) ||
          ((b.year || 0) - (a.year || 0)) || a.title.localeCompare(b.title, 'el');
      });
      html += '<section class="lib-group"><h2>' + TYPES[t] + ' <span>' + list.length + '</span></h2><div class="lib-list">' +
        list.map(function (d) { return docRow(d); }).join('') + '</div></section>';
    });
    body.innerHTML = html + oldBtn;
    bindOld();
  }

  function bindOld() {
    var b = $('#libOld');
    if (b) b.onclick = function () { st.showOld = !st.showOld; if (st.q) renderResults($('#libBody')); else renderBody(); };
  }

  // Νεότερη έκδοση του ίδιου είδους εγγράφου, στην ίδια γλώσσα, από οποιονδήποτε φορέα
  function newerOf(d) {
    if (!CORE[d.doc_type] || !d.year) return null;
    var best = null;
    st.docs.forEach(function (x) {
      if (x.id === d.id || x.doc_type !== d.doc_type || x.lang !== d.lang || !x.year || !inSport(x)) return;
      if (x.year > d.year && (!best || x.year > best.year)) best = x;
    });
    return best;
  }
  function isOld(d) { return !!newerOf(d); }

  function docRow(d) {
    var badges = '<span class="lib-src lib-src-' + d.source + '">' + SOURCES[d.source] + '</span>';
    if (d.year) badges += '<span class="lib-tag">' + d.year + '</span>';
    badges += '<span class="lib-tag">' + (d.lang === 'el' ? 'ΕΛ' : 'EN') + '</span>';
    var after = st.importDay + 864e5;   // ό,τι μπήκε την ημέρα της πρώτης εισαγωγής δεν είναι «νέο»
    if (daysAgo(d.updated_at) < 21 && new Date(d.updated_at).getTime() > after) {
      badges += '<span class="lib-tag lib-new">' + (new Date(d.first_seen).getTime() > after && daysAgo(d.first_seen) < 21 ? 'Νέο' : 'Ενημερώθηκε') + '</span>';
    }
    if (!d.has_text && d.file_type) badges += '<span class="lib-tag lib-dim" title="Δεν βρέθηκε κείμενο (π.χ. σκαναρισμένο ή φόρμα)">χωρίς αναζήτηση</span>';
    var older = '', nw = newerOf(d);
    if (nw) older = '<div class="lib-older">Παλαιότερη έκδοση — νεότερη: ' + esc(SOURCES[nw.source]) + ' ' + nw.year + '</div>';
    return '<a class="lib-doc" href="' + esc(d.url) + '" target="_blank" rel="noopener">' +
      '<span class="lib-ico">' + (d.file_type === 'docx' ? 'DOC' : 'PDF') + '</span>' +
      '<span class="lib-dt"><span class="lib-title">' + esc(d.title) + '</span>' +
      '<span class="lib-badges">' + badges + '</span>' + older + '</span>' +
      '<svg class="lib-arr" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M7 17 17 7M8 7h9v9"/></svg></a>';
  }

  // ------------------------------------------------------------------ αναζήτηση
  async function doSearch() {
    var body = $('#libBody');
    if (!st.q) { st.results = null; renderBody(); return; }
    body.innerHTML = '<div class="lib-loading">Αναζήτηση…</div>';
    var q = S.buildQuery(st.q, syn, 'and');
    if (!q.tsquery) { body.innerHTML = '<div class="lib-empty">Γράψε τουλάχιστον μία λέξη.</div>'; return; }
    var args = { q: q.tsquery, p_sport: st.sport, p_source: st.source || null, p_type: st.type || null, p_limit: 80 };
    var r = await st.sb.rpc('search_pages', args);
    var loose = false;
    if (!r.error && (!r.data || !r.data.length) && q.tsquery.indexOf('&') >= 0) {
      args.q = S.buildQuery(st.q, syn, 'or').tsquery; loose = true;
      r = await st.sb.rpc('search_pages', args);
    }
    if (r.error) { body.innerHTML = '<div class="lib-card lib-warn">Σφάλμα αναζήτησης: ' + esc(r.error.message) + '</div>'; return; }
    st.results = { rows: r.data || [], terms: q.terms, loose: loose };
    renderResults(body);
  }

  function renderResults(body) {
    var res = st.results;
    if (!res) { body.innerHTML = '<div class="lib-loading">Αναζήτηση…</div>'; return; }
    // Ομαδοποίηση ανά έγγραφο (μέχρι 3 σελίδες το καθένα)
    var groups = [], idx = {}, oldHits = {};
    res.rows.forEach(function (row) {
      var d = st.byId[row.doc_id]; if (!d) return;
      if (isOld(d)) { oldHits[d.id] = 1; if (!st.showOld) return; }
      if (!(row.doc_id in idx)) { idx[row.doc_id] = groups.length; groups.push({ d: d, rows: [] }); }
      var g = groups[idx[row.doc_id]];
      if (g.rows.length < 3) g.rows.push(row);
    });
    // Αντιστοίχιση και στους τίτλους (έγγραφα χωρίς κείμενο, π.χ. φόρμες)
    var nq = S.words(st.q).map(S.stem);
    var titleHits = st.docs.filter(function (d) {
      if (!visible(d) || d.id in idx || (!st.showOld && isOld(d))) return false;
      var nt = S.norm(d.title);
      return nq.length && nq.every(function (w) { return nt.indexOf(w) >= 0; });
    });

    var nOld = Object.keys(oldHits).length;
    var oldBtn = nOld ? '<div class="lib-oldbar"><button class="lib-btn lib-ghost" id="libOld">' +
      (st.showOld ? 'Απόκρυψη παλαιότερων εκδόσεων' : 'Αποτελέσματα και από παλαιότερες εκδόσεις (' + nOld + ')') + '</button></div>' : '';
    if (!groups.length && !titleHits.length) {
      body.innerHTML = '<div class="lib-empty">Δεν βρέθηκε τίποτα για «' + esc(st.q) + '» στο ' +
        (st.sport === 'beach' ? 'Beach Volleyball' : 'Volleyball') + '. Δοκίμασε άλλη λέξη ή την άλλη καρτέλα.</div>' + oldBtn;
      bindOld(); return;
    }
    var html = '<div class="lib-resinfo">' + groups.length + ' έγγραφα με αποτελέσματα' +
      (res.loose ? ' · <em>δεν βρέθηκαν όλες οι λέξεις μαζί — εμφανίζονται όσα έχουν κάποιες</em>' : '') + '</div>';
    html += groups.map(function (g) {
      var d = g.d;
      return '<article class="lib-hit"><div class="lib-hit-h"><a href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(d.title) + '</a>' +
        '<span class="lib-badges"><span class="lib-src lib-src-' + d.source + '">' + SOURCES[d.source] + '</span>' +
        (d.year ? '<span class="lib-tag">' + d.year + '</span>' : '') + '<span class="lib-tag">' + TYPES[d.doc_type] + '</span></span></div>' +
        g.rows.map(function (row) {
          return '<a class="lib-snip" href="' + esc(pageUrl(d, row.page)) + '" target="_blank" rel="noopener">' +
            '<span class="lib-page">σελ. ' + row.page + '</span><span>' + S.snippet(row.content, res.terms) + '</span></a>';
        }).join('') + '</article>';
    }).join('');
    if (titleHits.length) {
      html += '<section class="lib-group"><h2>Ταιριάζει ο τίτλος</h2><div class="lib-list">' +
        titleHits.map(function (d) { return docRow(d); }).join('') + '</div></section>';
    }
    body.innerHTML = html + oldBtn;
    bindOld();
  }

  function pageUrl(d, page) {
    // Τα περισσότερα προγράμματα προβολής PDF ανοίγουν απευθείας στη σελίδα με #page=N
    return d.file_type === 'pdf' ? d.url + '#page=' + page : d.url;
  }

  // ------------------------------------------------------------------ υποσέλιδο & διαχείριση
  function renderFoot() {
    var f = $('#libFoot'); if (!f) return;
    var s = '';
    if (st.run) {
      s += 'Τελευταίος έλεγχος των site: <b>' + fmtDate(st.run.finished_at) + '</b>';
      var bad = Object.keys(st.run.summary || {}).filter(function (k) { return !st.run.summary[k].ok; });
      if (bad.length) s += ' · <span class="lib-bad">χωρίς απάντηση: ' + bad.map(function (k) { return SOURCES[k] || k; }).join(', ') + '</span>';
    } else s += 'Δεν έχει γίνει ακόμα έλεγχος των site.';
    s += ' · ' + st.docs.length + ' έγγραφα';
    if (st.profile && st.profile.is_admin) s += ' · <button class="lib-link" id="libAdminBtn">Διαχείριση</button>';
    f.innerHTML = s;
    var b = $('#libAdminBtn'); if (b) b.onclick = renderAdmin;
  }

  async function renderAdmin() {
    var body = $('#libBody');
    body.innerHTML = '<div class="lib-loading">Φόρτωση…</div>';
    var p = await st.sb.from('profiles').select('*').order('created_at', { ascending: false });
    var r = await st.sb.from('runs').select('id,started_at,finished_at,ok,summary,report').order('id', { ascending: false }).limit(1);
    var users = p.data || [], run = r.data && r.data[0];
    var aa = await st.sb.rpc('get_auto_approve'), auto = !!(aa && aa.data);
    var html = '<div class="lib-admin"><div class="lib-admin-h"><h2>Χρήστες</h2><button class="lib-link" id="libBack">‹ Πίσω στα έγγραφα</button></div>';
    html += '<label class="lib-toggle"><input type="checkbox" id="libAuto"' + (auto ? ' checked' : '') + '> ' +
      '<span><b>Αυτόματη έγκριση νέων χρηστών</b><br><small>' + (auto
        ? 'Όποιος μπει με Google βλέπει αμέσως τα έγγραφα. Μπορείς να αφαιρέσεις πρόσβαση από κάποιον παρακάτω.'
        : 'Κάθε νέος χρήστης περιμένει έγκριση από εσένα.') + '</small></span></label>';
    html += '<div class="lib-users">' + users.map(function (u) {
      return '<div class="lib-user' + (u.approved ? '' : ' pending') + '"><div><b>' + esc(u.full_name || u.email) + '</b><br><small>' + esc(u.email || '') +
        (u.is_admin ? ' · διαχειριστής' : '') + (u.last_seen ? ' · τελ. είσοδος ' + fmtDate(u.last_seen) : '') + '</small></div>' +
        (u.is_admin ? '' : '<div class="lib-ub">' +
          (u.approved ? '<button class="lib-btn lib-ghost" data-act="revoke" data-id="' + u.id + '">Αφαίρεση πρόσβασης</button>'
                      : '<button class="lib-btn" data-act="approve" data-id="' + u.id + '">Έγκριση</button>') +
          '<button class="lib-btn lib-ghost lib-danger" data-act="delete" data-id="' + u.id + '">Διαγραφή</button></div>') + '</div>';
    }).join('') + '</div>';

    if (run) {
      html += '<h2>Τελευταίος έλεγχος site — ' + fmtDate(run.started_at) + (run.ok ? '' : ' <span class="lib-bad">(με σφάλματα)</span>') + '</h2>';
      html += '<table class="lib-table"><tr><th>Φορέας</th><th>Βρέθηκαν</th><th>Κρατήθηκαν</th><th>Νέα</th><th>Αλλαγές</th><th>Αφαιρέθηκαν</th><th></th></tr>' +
        Object.keys(run.summary || {}).map(function (k) {
          var x = run.summary[k];
          return '<tr><td>' + esc(x.name || k) + '</td><td>' + x.found + '</td><td>' + x.kept + '</td><td>' + x.new + '</td><td>' + x.changed +
            '</td><td>' + x.removed + '</td><td>' + (x.ok ? (x.errors ? '⚠️ ' + x.errors : '✓') : '<span class="lib-bad" title="' + esc(x.error || '') + '">σφάλμα</span>') + '</td></tr>';
        }).join('') + '</table>';
      var rep = run.report || {};
      html += details('Έγγραφα που ΔΕΝ μπήκαν (' + (rep.excluded || []).length + ')', rep.excluded, 'why');
      html += details('Παλαιότερες εκδόσεις που αντικαταστάθηκαν (' + (rep.superseded || []).length + ')', rep.superseded, 'why');
      if ((rep.errors || []).length) html += details('Σφάλματα (' + rep.errors.length + ')', rep.errors, 'error');
      html += '<p class="lib-small">Για να προσθέσεις ή να αφαιρέσεις κάτι, άλλαξε το <code>overrides.yaml</code> στο αποθετήριο του σεναρίου ενημέρωσης.</p>';
    }
    html += '</div>';
    body.innerHTML = html;
    $('#libBack').onclick = function () { renderBody(); };
    $('#libAuto').onchange = async function () {
      var v = this.checked, res = await st.sb.rpc('set_auto_approve', { v: v });
      if (res.error) { toast('Σφάλμα: ' + res.error.message); this.checked = !v; return; }
      toast(v ? 'Αυτόματη έγκριση: ενεργή' : 'Αυτόματη έγκριση: ανενεργή'); renderAdmin();
    };
    body.querySelectorAll('[data-act]').forEach(function (b) {
      b.onclick = async function () {
        var id = b.dataset.id, act = b.dataset.act, res;
        if (act === 'delete' && !confirm('Διαγραφή του χρήστη; Θα μπορεί να ξανακάνει αίτηση με νέα είσοδο.')) return;
        if (act === 'delete') res = await st.sb.from('profiles').delete().eq('id', id);
        else res = await st.sb.from('profiles').update({ approved: act === 'approve' }).eq('id', id);
        if (res.error) toast('Σφάλμα: ' + res.error.message); else { toast('Έγινε'); renderAdmin(); }
      };
    });
  }

  function details(title, rows, whyKey) {
    rows = rows || [];
    if (!rows.length) return '';
    return '<details class="lib-det"><summary>' + esc(title) + '</summary><ul>' + rows.map(function (x) {
      return '<li><b>' + esc(SOURCES[x.source] || x.source || '') + '</b> · ' +
        (x.url ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.title || x.url) + '</a>' : esc(x.title || '')) +
        ' <small>— ' + esc(x[whyKey] || '') + '</small></li>';
    }).join('') + '</ul></details>';
  }

  boot();
})();
