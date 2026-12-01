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
    var box = $('#libUser'); if (!box) return;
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

  // ------------------------------------------------------------------ οθόνες (διευθύνσεις με #)
  //  #/beach  ·  #/beach/rules  ·  #/beach/search/<λέξεις>  ·  #/admin
  var TYPE_COLORS = { rules: '#1f7fc4', casebook: '#6b4fa0', guidelines: '#2f7d6d', challenge: '#c0392b',
    referees: '#b7791f', competitions: '#0e7a5f', supervisors: '#155a8a' };
  var TYPE_HINT = {
    rules: 'Επίσημοι κανονισμοί και αλλαγές', casebook: 'Περιπτώσεις και ερμηνείες',
    guidelines: 'Οδηγίες και κατευθύνσεις διαιτησίας', challenge: 'Video challenge / video check',
    referees: 'Πρωτόκολλα, φύλλα, σεμινάρια', competitions: 'Προκηρύξεις και κανονισμοί διοργάνωσης',
    supervisors: 'Reports, φόρμες, checklists'
  };

  function render() { window.addEventListener('hashchange', route); route(); }
  function go(h) { if (location.hash === h) route(); else location.hash = h; }

  function route() {
    if (!st.profile || !st.profile.approved) return;
    var parts = location.hash.replace(/^#\/?/, '').split('/').map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } });
    if (parts[0] === 'admin' && st.profile.is_admin) { renderFrame(true); renderAdmin(); return; }
    if (parts[0] === 'volley' || parts[0] === 'beach') { st.sport = parts[0]; lsSet('lib_sport', st.sport); }
    st.type = ''; st.q = ''; st.source = '';
    if (parts[1] === 'search') st.q = parts.slice(2).join('/');
    else if (parts[1] && SPORT_TYPES[st.sport].indexOf(parts[1]) >= 0) st.type = parts[1];
    renderFrame(false);
    if (st.q) doSearch(); else if (st.type) renderCategory(); else renderHome();
    window.scrollTo(0, 0);
  }

  function renderFrame(isAdmin) {
    app.innerHTML =
      (isAdmin ? '' :
      '<div class="lib-seg" role="tablist">' + segBtn('volley', 'Volleyball') + segBtn('beach', 'Beach Volleyball') + '</div>' +
      '<form class="lib-search" id="libForm" role="search">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
        '<input id="libQ" type="search" enterkeyhint="search" autocomplete="off" placeholder="Αναζήτηση μέσα στα έγγραφα" value="' + esc(st.q) + '">' +
      '</form>') +
      '<div id="libBody"></div><div class="lib-foot" id="libFoot"></div>';
    if (!isAdmin) {
      app.querySelectorAll('[data-sport]').forEach(function (b) {
        b.onclick = function () {
          var sp = b.dataset.sport, rest = '';
          if (st.q) rest = '/search/' + encodeURIComponent(st.q);
          else if (st.type && SPORT_TYPES[sp].indexOf(st.type) >= 0) rest = '/' + st.type;
          go('#/' + sp + rest);
        };
      });
      $('#libForm').onsubmit = function (e) {
        e.preventDefault();
        var q = $('#libQ').value.trim();
        $('#libQ').blur();
        go('#/' + st.sport + (q ? '/search/' + encodeURIComponent(q) : ''));
      };
    }
    renderFoot();
  }

  function segBtn(v, label) {
    return '<button type="button" role="tab" aria-selected="' + (st.sport === v) + '" class="' + (st.sport === v ? 'on' : '') +
      '" data-sport="' + v + '">' + label + '</button>';
  }
  function inSport(d) { return d.sport === st.sport || d.sport === 'both'; }
  function visible(d) {
    return inSport(d) && (!st.source || d.source === st.source) && (!st.type || d.doc_type === st.type) &&
      SPORT_TYPES[st.sport].indexOf(d.doc_type) >= 0;
  }
  function current(list) { return list.filter(function (d) { return !isOld(d); }); }
  function isFresh(d) { return daysAgo(d.updated_at) < 21 && new Date(d.updated_at).getTime() > st.importDay + 864e5; }

  // Αρχική: πλακίδια ανά είδος
  function renderHome() {
    var body = $('#libBody');
    var mine = current(st.docs.filter(function (d) { return inSport(d) && SPORT_TYPES[st.sport].indexOf(d.doc_type) >= 0; }));
    var html = '<div class="lib-tiles">' + SPORT_TYPES[st.sport].map(function (t) {
      var list = mine.filter(function (d) { return d.doc_type === t; });
      if (!list.length) return '';
      var last = list.map(function (d) { return d.updated_at || ''; }).sort().pop();
      var fresh = list.some(isFresh);
      return '<a class="lib-tile" style="--tc:' + TYPE_COLORS[t] + '" href="#/' + st.sport + '/' + t + '">' +
        '<span class="lib-tile-n">' + TYPES[t] + (fresh ? ' <i class="lib-dot" title="Νέα ή ενημερωμένα έγγραφα"></i>' : '') + '</span>' +
        '<span class="lib-tile-c">' + list.length + ' έγγραφα · ' + fmtDate(last) + '</span></a>';
    }).join('') + '</div>';
    var recent = mine.filter(isFresh).sort(function (a, b) { return (b.updated_at || '').localeCompare(a.updated_at || ''); }).slice(0, 6);
    if (recent.length) {
      html += '<h2 class="lib-h2">Πρόσφατες ενημερώσεις</h2><div class="lib-rows">' + recent.map(function (d) { return docRow(d, true); }).join('') + '</div>';
    }
    body.innerHTML = html;
  }

  // Λίστα ενός είδους
  function renderCategory() {
    var body = $('#libBody');
    var all = st.docs.filter(function (d) { return inSport(d) && d.doc_type === st.type; });
    var srcs = SOURCE_ORDER.filter(function (s) { return all.some(function (d) { return d.source === s; }); });
    body.innerHTML =
      '<div class="lib-head"><a class="lib-back" href="#/' + st.sport + '" aria-label="Πίσω">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg></a>' +
        '<h1 style="--tc:' + TYPE_COLORS[st.type] + '">' + TYPES[st.type] + '</h1></div>' +
      '<div class="lib-filters"><input id="libFlt" type="search" placeholder="Φίλτρο τίτλου" autocomplete="off">' +
        (srcs.length > 1 ? '<select id="libSrc"><option value="">Όλοι οι φορείς</option>' +
          srcs.map(function (s) { return '<option value="' + s + '">' + SOURCES[s] + '</option>'; }).join('') + '</select>' : '') +
      '</div><div id="libList"></div>';
    var draw = function () {
      var f = S.norm($('#libFlt').value.trim()), src = $('#libSrc') ? $('#libSrc').value : '';
      var list = all.filter(function (d) { return (!src || d.source === src) && (!f || S.norm(d.title).indexOf(f) >= 0); });
      var old = list.filter(isOld), cur = st.showOld ? list : current(list);
      cur.sort(function (a, b) {
        return ((b.year || 0) - (a.year || 0)) || (SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source)) ||
          a.title.localeCompare(b.title, 'el');
      });
      var oldBtn = old.length ? '<div class="lib-oldbar"><button type="button" class="lib-link" id="libOld">' +
        (st.showOld ? 'Απόκρυψη παλαιότερων εκδόσεων' : 'Εμφάνιση παλαιότερων εκδόσεων (' + old.length + ')') + '</button></div>' : '';
      $('#libList').innerHTML = (cur.length ? '<div class="lib-rows">' + cur.map(function (d) { return docRow(d); }).join('') + '</div>'
        : '<p class="lib-empty">' + (old.length ? 'Υπάρχουν μόνο παλαιότερες εκδόσεις — η νεότερη είναι σε άλλον φορέα.' : 'Δεν βρέθηκαν έγγραφα.') + '</p>') + oldBtn;
      var b = $('#libOld'); if (b) b.onclick = function () { st.showOld = !st.showOld; draw(); };
    };
    $('#libFlt').oninput = draw;
    if ($('#libSrc')) $('#libSrc').onchange = draw;
    draw();
  }

  function isOld(d) { return !!newerOf(d); }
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

  function docRow(d, showType) {
    var ext = (d.file_type || 'pdf').toUpperCase();
    var meta = [SOURCES[d.source]];
    if (d.year) meta.push(d.year);
    if (d.lang === 'el') meta.push('Ελληνικά');
    if (showType) meta.push(TYPES[d.doc_type]);
    var badges = '';
    if (isFresh(d)) badges += '<span class="lib-badge lib-new">' + (new Date(d.first_seen).getTime() > st.importDay + 864e5 ? 'Νέο' : 'Ενημερώθηκε') + '</span>';
    var nw = newerOf(d);
    if (nw) badges += '<span class="lib-badge lib-warn">Νεότερη: ' + esc(SOURCES[nw.source]) + ' ' + nw.year + '</span>';
    return '<a class="lib-row" href="' + esc(d.url) + '" target="_blank" rel="noopener">' +
      '<span class="lib-ext lib-ext-' + esc(d.file_type || 'pdf') + '">' + esc(ext) + '</span>' +
      '<span class="lib-rmain"><span class="lib-rtitle">' + esc(d.title) + '</span>' +
      '<span class="lib-rmeta">' + meta.map(esc).join(' · ') + badges + '</span></span></a>';
  }

  // ------------------------------------------------------------------ αναζήτηση
  async function doSearch() {
    var body = $('#libBody');
    body.innerHTML = '<div class="lib-loading">Αναζήτηση…</div>';
    var q = S.buildQuery(st.q, syn, 'and');
    if (!q.tsquery) { body.innerHTML = '<p class="lib-empty">Γράψε τουλάχιστον μία λέξη.</p>'; return; }
    var args = { q: q.tsquery, p_sport: st.sport, p_source: null, p_type: null, p_limit: 80 };
    var r = await st.sb.rpc('search_pages', args);
    var loose = false;
    if (!r.error && (!r.data || !r.data.length) && q.tsquery.indexOf('&') >= 0) {
      args.q = S.buildQuery(st.q, syn, 'or').tsquery; loose = true;
      r = await st.sb.rpc('search_pages', args);
    }
    if (r.error) { body.innerHTML = '<p class="lib-empty">Σφάλμα αναζήτησης: ' + esc(r.error.message) + '</p>'; return; }
    st.results = { rows: r.data || [], terms: q.terms, loose: loose };
    renderResults(body);
  }

  function renderResults(body) {
    var res = st.results;
    var groups = [], idx = {}, oldHits = {};
    res.rows.forEach(function (row) {
      var d = st.byId[row.doc_id]; if (!d || !visible(d)) return;
      if (isOld(d)) { oldHits[d.id] = 1; if (!st.showOld) return; }
      if (!(row.doc_id in idx)) { idx[row.doc_id] = groups.length; groups.push({ d: d, rows: [] }); }
      var g = groups[idx[row.doc_id]];
      if (g.rows.length < 2) g.rows.push(row);
    });
    var nq = S.words(st.q).map(S.stem);
    var titleHits = st.docs.filter(function (d) {
      if (!visible(d) || d.id in idx || (!st.showOld && isOld(d))) return false;
      var nt = S.norm(d.title);
      return nq.length && nq.every(function (w) { return nt.indexOf(w) >= 0; });
    });
    var nOld = Object.keys(oldHits).length;
    var oldBtn = nOld ? '<div class="lib-oldbar"><button type="button" class="lib-link" id="libOld">' +
      (st.showOld ? 'Απόκρυψη παλαιότερων εκδόσεων' : 'Και από παλαιότερες εκδόσεις (' + nOld + ')') + '</button></div>' : '';
    var head = '<div class="lib-head"><a class="lib-back" href="#/' + st.sport + '" aria-label="Πίσω">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg></a>' +
      '<h1>«' + esc(st.q) + '»</h1></div>';
    if (!groups.length && !titleHits.length) {
      body.innerHTML = head + '<p class="lib-empty">Δεν βρέθηκε τίποτα στο ' + (st.sport === 'beach' ? 'Beach Volleyball' : 'Volleyball') +
        '. Δοκίμασε άλλη λέξη ή την άλλη καρτέλα.</p>' + oldBtn;
      bindOld(); return;
    }
    var html = head + '<p class="lib-resinfo">' + groups.length + ' έγγραφα' + (res.loose ? ' · με κάποιες από τις λέξεις' : '') + '</p>';
    html += groups.map(function (g) {
      var d = g.d;
      return '<article class="lib-hit"><a class="lib-hit-t" href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(d.title) + '</a>' +
        '<div class="lib-rmeta">' + esc(SOURCES[d.source]) + (d.year ? ' · ' + d.year : '') + ' · ' + esc(TYPES[d.doc_type]) + '</div>' +
        g.rows.map(function (row) {
          return '<a class="lib-snip" href="' + esc(pageUrl(d, row.page)) + '" target="_blank" rel="noopener">' +
            '<span class="lib-page">σελ. ' + row.page + '</span><span>' + S.snippet(row.content, res.terms, 200) + '</span></a>';
        }).join('') + '</article>';
    }).join('');
    if (titleHits.length) html += '<h2 class="lib-h2">Ταιριάζει ο τίτλος</h2><div class="lib-rows">' + titleHits.map(function (d) { return docRow(d, true); }).join('') + '</div>';
    body.innerHTML = html + oldBtn;
    bindOld();
  }
  function bindOld() {
    var b = $('#libOld');
    if (b) b.onclick = function () { st.showOld = !st.showOld; renderResults($('#libBody')); };
  }

  function pageUrl(d, page) {
    return d.file_type === 'pdf' ? d.url + '#page=' + page : d.url;
  }

  // ------------------------------------------------------------------ υποσέλιδο & διαχείριση
  function renderFoot() {
    var f = $('#libFoot'); if (!f) return;
    var parts = [];
    if (st.run) parts.push('Ενημέρωση: ' + fmtDate(st.run.finished_at));
    if (st.profile && st.profile.is_admin) parts.push('<a href="#/admin">Διαχείριση</a>');
    parts.push('<button type="button" class="lib-link" id="libOut">Αποσύνδεση</button>');
    parts.push('<a href="privacy.html">Απόρρητο</a>');
    f.innerHTML = parts.join(' · ');
    $('#libOut').onclick = function () { st.sb.auth.signOut(); };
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
    $('#libBack').onclick = function () { go('#/' + st.sport); };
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
