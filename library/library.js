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
    showOld: false, importDay: 0, events: null, calCat: '', calPast: false
  };
  var CATS = { gr: 'Ελλάδα', cev: 'CEV', zonal: 'Ζωνικές', fivb: 'FIVB' };
  var CAT_COLORS = { gr: 'var(--c-eope)', cev: 'var(--c-cev)', zonal: 'var(--c-sydpeaaa)', fivb: 'var(--c-fivb)' };
  var GENDER = { M: 'Άνδρες', W: 'Γυναίκες', MW: 'Άνδρες & Γυναίκες' };
  var MONTHS = ['Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος', 'Ιούλιος', 'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος'];
  var MON_SHORT = ['ΙΑΝ', 'ΦΕΒ', 'ΜΑΡ', 'ΑΠΡ', 'ΜΑΪ', 'ΙΟΥΝ', 'ΙΟΥΛ', 'ΑΥΓ', 'ΣΕΠ', 'ΟΚΤ', 'ΝΟΕ', 'ΔΕΚ'];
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
  //  #/beach (αρχική) · #/beach/src/fivb (φορέας) · #/search/beach/<λέξεις> · #/admin
  var SRC_COLORS = { fivb: 'var(--c-fivb)', cev: 'var(--c-cev)', eope: 'var(--c-eope)', odbe: 'var(--c-odbe)',
    sydpeaaa: 'var(--c-sydpeaaa)', sydpedap: 'var(--c-sydpedap)' };
  var SRC_FULL = { fivb: 'Fédération Internationale de Volleyball', cev: 'Confédération Européenne de Volleyball',
    eope: 'Ελληνική Ομοσπονδία Πετοσφαίρισης', odbe: 'Ομοσπονδία Διαιτητών Βόλεϊ Ελλάδος',
    sydpeaaa: 'Σύνδ. Διαιτητών Αθήνας & Αν. Αττικής', sydpedap: 'Σύνδ. Διαιτητών Δ. Αττικής & Πειραιά' };
  var ICON = {
    back: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    search: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    volley: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18M3.5 9.5c5 1 10 4 12 10M20.5 9.5c-5 1-8.5 5-8.5 11.5"/></svg>',
    beach: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="16.5" cy="6.5" r="3"/><path d="M2 20c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.5 5-1M7 17 10 8"/></svg>',
    admin: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    cal: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    warn: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3 2 21h20L12 3z"/><path d="M12 10v5M12 18h.01"/></svg>'
  };

  function render() {
    window.addEventListener('hashchange', route);
    app.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-rm]');
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      var d = st.byId[b.dataset.rm];
      if (!d || !confirm('Αφαίρεση του «' + d.title + '» από τη βιβλιοθήκη;\n\nΔεν θα ξαναμπεί στις ενημερώσεις (ούτε νεότερες εκδόσεις του). Μπορείς να το επαναφέρεις από τη Διαχείριση.')) return;
      var r = await st.sb.rpc('exclude_document', { p_id: d.id });
      if (r.error) { toast('Σφάλμα: ' + r.error.message); return; }
      st.docs = st.docs.filter(function (x) { return x.id !== d.id; }); delete st.byId[d.id];
      toast('Αφαιρέθηκε'); route();
    });
    route();
  }
  function go(h) { if (location.hash === h) route(); else location.hash = h; }
  function sportName(sp) { return sp === 'beach' ? 'Beach Volleyball' : 'Volleyball'; }

  function route() {
    if (!st.profile || !st.profile.approved) return;
    var parts = location.hash.replace(/^#\/?/, '').split('/').map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } });
    st.source = ''; st.type = ''; st.q = '';
    var tab;
    if (parts[0] === 'admin' && st.profile.is_admin) { tab = 'admin'; }
    else if (parts[0] === 'cal') {
      tab = 'cal';
      if (parts[1] === 'volley' || parts[1] === 'beach') st.sport = parts[1];
      st.calCat = CATS[parts[2]] ? parts[2] : '';
    }
    else if (parts[0] === 'search') {
      tab = 'search';
      if (parts[1] === 'volley' || parts[1] === 'beach') st.sport = parts[1];
      st.q = parts.slice(2).join('/');
    } else {
      if (parts[0] === 'volley' || parts[0] === 'beach') st.sport = parts[0];
      tab = st.sport;
      if (parts[1] === 'src' && SOURCES[parts[2]]) st.source = parts[2];
    }
    lsSet('lib_sport', st.sport);
    renderTabs(tab);
    if (tab === 'admin') renderAdmin();
    else if (tab === 'cal') renderCalendar();
    else if (tab === 'search') renderSearch();
    else if (st.source) renderSource();
    else renderHome();
    window.scrollTo(0, 0);
  }

  function renderTabs(tab) {
    var tabs = [['#/volley', 'volley', 'Volleyball'], ['#/beach', 'beach', 'Beach Volleyball'],
                ['#/cal/' + st.sport, 'cal', 'Ημερολόγιο'], ['#/search/' + st.sport + '/', 'search', 'Αναζήτηση']];
    if (st.profile.is_admin) tabs.push(['#/admin', 'admin', 'Διαχείριση']);
    $('#libTabs').innerHTML = tabs.map(function (t) {
      return '<a href="' + t[0] + '" class="' + (t[1] === tab ? 'on' : '') + '">' + ICON[t[1]] + '<span>' + t[2] + '</span></a>';
    }).join('');
  }

  function inSport(d) { return d.sport === st.sport || d.sport === 'both'; }
  function inScope(d) { return inSport(d) && SPORT_TYPES[st.sport].indexOf(d.doc_type) >= 0; }
  function visible(d) { return inScope(d) && (!st.source || d.source === st.source); }
  function current(list) { return list.filter(function (d) { return !isOld(d); }); }
  function isFresh(d) { return daysAgo(d.updated_at) < 21 && new Date(d.updated_at).getTime() > st.importDay + 864e5; }

  function searchBox(q) {
    return '<form class="searchbox" id="libForm" role="search">' + ICON.search +
      '<input id="libQ" type="search" enterkeyhint="search" autocomplete="off" placeholder="Αναζήτηση μέσα στα έγγραφα (π.χ. κλήρωση, αντένα)" value="' + esc(q || '') + '">' +
      '<button class="btn" type="submit">Αναζήτηση</button></form>';
  }
  function bindSearchBox() {
    $('#libForm').onsubmit = function (e) {
      e.preventDefault();
      var q = $('#libQ').value.trim(); $('#libQ').blur();
      if (q) go('#/search/' + st.sport + '/' + encodeURIComponent(q));
    };
  }

  // Αρχική: πλακίδια ανά φορέα + πρόσφατα ενημερωμένα
  function renderHome() {
    var mine = current(st.docs.filter(inScope));
    var html = '<h1>' + sportName(st.sport) + '</h1>' + searchBox() + '<div class="tiles">' +
      SOURCE_ORDER.map(function (src) {
        var list = mine.filter(function (d) { return d.source === src; });
        if (!list.length) return '';
        var last = list.map(function (d) { return d.updated_at || ''; }).sort().pop();
        return '<a class="tile" style="--cc:' + SRC_COLORS[src] + '" href="#/' + st.sport + '/src/' + src + '">' +
          '<span class="tile-name">' + SOURCES[src] + '</span>' +
          '<span class="tile-count">' + list.length + ' έγγραφα</span>' +
          '<span class="tile-date">Ενημερώθηκε ' + fmtDate(last) + '</span></a>';
      }).join('') + '</div>';
    var recent = mine.slice().sort(function (a, b) {
      return (b.updated_at || '').localeCompare(a.updated_at || '') || ((b.year || 0) - (a.year || 0));
    }).slice(0, 8);
    if (recent.length) html += '<h2>Πρόσφατα ενημερωμένα</h2><div class="list">' + recent.map(function (d) { return docRow(d, true); }).join('') + '</div>';
    if (st.run) html += '<p class="foot muted">Τελευταίος έλεγχος των site: ' + fmtDateTime(st.run.finished_at) + '</p>';
    app.innerHTML = html + footLinks();
    bindSearchBox(); bindFoot();
  }

  // Ένας φορέας: κουμπιά ανά είδος, φίλτρο, ταξινόμηση
  function renderSource() {
    var src = st.source;
    var all = st.docs.filter(visible);
    var types = SPORT_TYPES[st.sport].filter(function (t) { return all.some(function (d) { return d.doc_type === t; }); });
    var sel = { t: '', sort: 'type', f: '' };
    app.innerHTML =
      '<div class="page-head"><a class="back" href="#/' + st.sport + '" aria-label="Πίσω">' + ICON.back + '</a>' +
        '<h1 style="color:' + SRC_COLORS[src] + '">' + SOURCES[src] + '</h1></div>' +
      '<p class="muted sub">' + esc(SRC_FULL[src]) + ' · ' + sportName(st.sport) + '</p>' +
      searchBox() +
      '<div class="filters"><input id="libFlt" type="search" placeholder="Φίλτρο στους τίτλους" autocomplete="off">' +
        '<select id="libSort"><option value="type">Ανά είδος</option><option value="year">Νεότερα πρώτα</option><option value="title">Αλφαβητικά</option></select></div>' +
      (types.length > 1 ? '<div class="chips" id="libChips"><button class="on" data-t="">Όλα</button>' +
        types.map(function (t) { return '<button data-t="' + t + '">' + TYPES[t] + '</button>'; }).join('') + '</div>' : '') +
      '<div id="libList"></div>' + footLinks();
    bindSearchBox(); bindFoot();
    var draw = function () {
      var f = S.norm(sel.f);
      var list = all.filter(function (d) { return (!sel.t || d.doc_type === sel.t) && (!f || S.norm(d.title).indexOf(f) >= 0); });
      var old = list.filter(isOld), cur = st.showOld ? list : current(list);
      var byTitle = function (a, b) { return a.title.localeCompare(b.title, 'el'); };
      var byYear = function (a, b) { return ((b.year || 0) - (a.year || 0)) || byTitle(a, b); };
      cur.sort(sel.sort === 'title' ? byTitle : byYear);
      var html = '';
      if (!cur.length) html = '<p class="muted center">' + (old.length ? 'Υπάρχουν μόνο παλαιότερες εκδόσεις — η νεότερη είναι σε άλλον φορέα.' : 'Δεν βρέθηκαν έγγραφα.') + '</p>';
      else if (sel.sort === 'type' && !sel.t) {
        html = SPORT_TYPES[st.sport].map(function (t) {
          var g = cur.filter(function (d) { return d.doc_type === t; });
          return g.length ? '<h3 class="group">' + TYPES[t] + '</h3><div class="list">' + g.map(function (d) { return docRow(d); }).join('') + '</div>' : '';
        }).join('');
      } else html = '<div class="list">' + cur.map(function (d) { return docRow(d); }).join('') + '</div>';
      if (old.length) html += '<p class="center"><button type="button" class="btn ghost small" id="libOld">' +
        (st.showOld ? 'Απόκρυψη παλαιότερων εκδόσεων' : 'Εμφάνιση παλαιότερων εκδόσεων (' + old.length + ')') + '</button></p>';
      $('#libList').innerHTML = html;
      var b = $('#libOld'); if (b) b.onclick = function () { st.showOld = !st.showOld; draw(); };
    };
    $('#libFlt').oninput = function () { sel.f = this.value.trim(); draw(); };
    $('#libSort').onchange = function () { sel.sort = this.value; draw(); };
    app.querySelectorAll('#libChips button').forEach(function (b) {
      b.onclick = function () { sel.t = b.dataset.t; app.querySelectorAll('#libChips button').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    });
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

  function docRow(d, showSource) {
    var ext = (d.file_type || 'pdf').toLowerCase();
    var meta = '';
    if (showSource) meta += '<span class="chip" style="--cc:' + SRC_COLORS[d.source] + '">' + SOURCES[d.source] + '</span>';
    if (d.year) meta += '<span>' + d.year + '</span>';
    if (d.n_pages) meta += '<span>' + d.n_pages + ' σελ.</span>';
    if (d.lang === 'el') meta += '<span>Ελληνικά</span>';
    var badges = '';
    if (isFresh(d)) badges += '<span class="badge">' + (new Date(d.first_seen).getTime() > st.importDay + 864e5 ? 'Νέο' : 'Ενημερώθηκε') + '</span>';
    var nw = newerOf(d);
    if (nw) badges += '<span class="badge warn">' + ICON.warn + 'Νεότερη έκδοση: ' + esc(SOURCES[nw.source]) + ' ' + nw.year + '</span>';
    var row = '<a class="doc-row" href="' + esc(d.url) + '" target="_blank" rel="noopener">' +
      '<span class="ext ext-' + esc(ext) + '">' + esc(ext.toUpperCase()) + '</span>' +
      '<span class="doc-main"><span class="doc-title">' + esc(d.title) + '</span>' +
      (meta ? '<span class="doc-meta">' + meta + '</span>' : '') + (badges ? '<span class="badges">' + badges + '</span>' : '') + '</span></a>';
    if (!(st.profile && st.profile.is_admin)) return row;
    return '<div class="doc-wrap">' + row + '<button type="button" class="rm" data-rm="' + esc(d.id) + '" title="Αφαίρεση από τη βιβλιοθήκη" aria-label="Αφαίρεση">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button></div>';
  }

  // ------------------------------------------------------------------ αναζήτηση
  function renderSearch() {
    app.innerHTML = '<h1>Αναζήτηση</h1>' + searchBox(st.q) +
      '<div class="chips" id="libSp">' +
        ['volley', 'beach'].map(function (sp) { return '<button data-sp="' + sp + '" class="' + (st.sport === sp ? 'on' : '') + '">' + sportName(sp) + '</button>'; }).join('') +
      '</div><div id="libRes"></div>' + footLinks();
    bindSearchBox(); bindFoot();
    app.querySelectorAll('#libSp button').forEach(function (b) {
      b.onclick = function () { st.sport = b.dataset.sp; go('#/search/' + st.sport + '/' + encodeURIComponent($('#libQ').value.trim())); };
    });
    if (st.q) doSearch();
    else $('#libRes').innerHTML = '<p class="muted">Η αναζήτηση γίνεται μέσα στο κείμενο κάθε σελίδας, χωρίς τόνους, και βρίσκει και τις αγγλικές λέξεις (π.χ. «κλήρωση» → draw, coin toss). Για ακριβή φράση βάλε «εισαγωγικά».</p>';
  }

  async function doSearch() {
    var box = $('#libRes');
    box.innerHTML = '<p class="muted center">Αναζήτηση…</p>';
    var q = S.buildQuery(st.q, syn, 'and');
    if (!q.tsquery) { box.innerHTML = '<p class="muted">Γράψε τουλάχιστον μία λέξη.</p>'; return; }
    var args = { q: q.tsquery, p_sport: st.sport, p_source: null, p_type: null, p_limit: 80 };
    var r = await st.sb.rpc('search_pages', args);
    var loose = false;
    if (!r.error && (!r.data || !r.data.length) && q.tsquery.indexOf('&') >= 0) {
      args.q = S.buildQuery(st.q, syn, 'or').tsquery; loose = true;
      r = await st.sb.rpc('search_pages', args);
    }
    if (r.error) { box.innerHTML = '<p class="muted">Σφάλμα αναζήτησης: ' + esc(r.error.message) + '</p>'; return; }
    st.results = { rows: r.data || [], terms: q.terms, loose: loose };
    renderResults();
  }

  function renderResults() {
    var box = $('#libRes'), res = st.results;
    var groups = [], idx = {}, oldHits = {};
    res.rows.forEach(function (row) {
      var d = st.byId[row.doc_id]; if (!d || !inScope(d)) return;
      if (isOld(d)) { oldHits[d.id] = 1; if (!st.showOld) return; }
      if (!(row.doc_id in idx)) { idx[row.doc_id] = groups.length; groups.push({ d: d, rows: [] }); }
      var g = groups[idx[row.doc_id]];
      if (g.rows.length < 2) g.rows.push(row);
    });
    var nq = S.words(st.q).map(S.stem);
    var titleHits = st.docs.filter(function (d) {
      if (!inScope(d) || d.id in idx || (!st.showOld && isOld(d))) return false;
      var nt = S.norm(d.title);
      return nq.length && nq.every(function (w) { return nt.indexOf(w) >= 0; });
    });
    var nOld = Object.keys(oldHits).length;
    var oldBtn = nOld ? '<p class="center"><button type="button" class="btn ghost small" id="libOld">' +
      (st.showOld ? 'Απόκρυψη παλαιότερων εκδόσεων' : 'Και από παλαιότερες εκδόσεις (' + nOld + ')') + '</button></p>' : '';
    if (!groups.length && !titleHits.length) {
      box.innerHTML = '<p class="muted center">Δεν βρέθηκε τίποτα στο ' + sportName(st.sport) + '. Δοκίμασε άλλη λέξη ή την άλλη κατηγορία.</p>' + oldBtn;
    } else {
      var html = '<p class="muted">' + groups.length + ' έγγραφα' + (res.loose ? ' · με κάποιες από τις λέξεις' : '') + '</p>';
      if (groups.length) html += '<div class="list">' + groups.map(function (g) {
        var d = g.d;
        return '<div class="hit"><a class="doc-title" href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(d.title) + '</a>' +
          '<div class="doc-meta"><span class="chip" style="--cc:' + SRC_COLORS[d.source] + '">' + SOURCES[d.source] + '</span>' +
          (d.year ? '<span>' + d.year + '</span>' : '') + '<span>' + esc(TYPES[d.doc_type]) + '</span></div>' +
          g.rows.map(function (row) {
            return '<a class="snip" href="' + esc(pageUrl(d, row.page)) + '" target="_blank" rel="noopener">' +
              '<span class="pg">σελ. ' + row.page + '</span><span>' + S.snippet(row.content, res.terms, 200) + '</span></a>';
          }).join('') + '</div>';
      }).join('') + '</div>';
      if (titleHits.length) html += '<h2>Ταιριάζει ο τίτλος</h2><div class="list">' + titleHits.map(function (d) { return docRow(d, true); }).join('') + '</div>';
      box.innerHTML = html + oldBtn;
    }
    var b = $('#libOld'); if (b) b.onclick = function () { st.showOld = !st.showOld; renderResults(); };
  }

  function pageUrl(d, page) {
    return d.file_type === 'pdf' ? d.url + '#page=' + page : d.url;
  }
  function fmtDateTime(s) {
    return new Date(s).toLocaleString('el-GR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  // ------------------------------------------------------------------ υποσέλιδο & διαχείριση
  function footLinks() {
    var name = st.user && ((st.user.user_metadata && (st.user.user_metadata.full_name || st.user.user_metadata.name)) || st.user.email);
    return '<p class="foot muted">' + (name ? esc(name) + ' · ' : '') +
      '<button type="button" class="linkbtn" id="libOut">Αποσύνδεση</button> · <a href="privacy.html">Απόρρητο</a></p>';
  }
  function bindFoot() { var b = $('#libOut'); if (b) b.onclick = function () { st.sb.auth.signOut(); }; }
  function renderFoot() {}

  // ------------------------------------------------------------------ ημερολόγιο
  async function loadEvents() {
    if (st.events) return st.events;
    var all = [], from = 0;
    for (;;) {
      var r = await st.sb.from('events').select('id,sport,category,series,name,place,country,start_date,end_date,gender,url,source,hidden')
        .order('start_date', { ascending: true, nullsFirst: false }).range(from, from + 999);
      if (r.error) throw r.error;
      all = all.concat(r.data || []);
      if (!r.data || r.data.length < 1000) break;
      from += 1000;
    }
    all.sort(function (x, y) { return (x.start_date || '9999').localeCompare(y.start_date || '9999') || x.name.localeCompare(y.name); });
    st.events = all;
    return all;
  }
  function isoToday() { var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
  function dm(s) { return s ? +s.slice(8, 10) + '/' + +s.slice(5, 7) : ''; }
  function dateRange(e) {
    if (!e.start_date) return '';
    if (!e.end_date || e.end_date === e.start_date) return dm(e.start_date) + '/' + e.start_date.slice(0, 4);
    return dm(e.start_date) + ' – ' + dm(e.end_date) + '/' + e.end_date.slice(0, 4);
  }

  async function renderCalendar() {
    var sp = st.sport;
    app.innerHTML = '<h1>Ημερολόγιο διοργανώσεων</h1>' +
      '<div class="chips seg" id="calSp">' + ['volley', 'beach'].map(function (x) {
        return '<a href="#/cal/' + x + (st.calCat ? '/' + st.calCat : '') + '" class="' + (x === sp ? 'on' : '') + '">' + sportName(x) + '</a>';
      }).join('') + '</div><div id="calBody"><div class="lib-loading">Φόρτωση…</div></div>' + footLinks();
    bindFoot();
    var evs;
    try { evs = await loadEvents(); }
    catch (err) { $('#calBody').innerHTML = '<div class="lib-card lib-warn">Σφάλμα: ' + esc(err.message || err) + '</div>'; return; }
    if (sp !== st.sport || !$('#calBody')) return;
    var mine = evs.filter(function (e) { return e.sport === sp; });
    var counts = {}; mine.forEach(function (e) { counts[e.category] = (counts[e.category] || 0) + 1; });
    var sel = { f: '' };
    var html = '<div class="chips" id="calCats"><a href="#/cal/' + sp + '" class="' + (st.calCat ? '' : 'on') + '">Όλες</a>' +
      ['gr', 'cev', 'zonal', 'fivb'].filter(function (c) { return counts[c]; }).map(function (c) {
        return '<a href="#/cal/' + sp + '/' + c + '" class="' + (st.calCat === c ? 'on' : '') + '" style="--cc:' + CAT_COLORS[c] + '"><i class="dot"></i>' + CATS[c] + '</a>';
      }).join('') + '</div>' +
      '<div class="filters"><input id="calFlt" type="search" placeholder="Φίλτρο (όνομα, πόλη, χώρα…)" autocomplete="off"></div><div id="calList"></div>';
    if (st.profile.is_admin) html += calAddForm(sp);
    $('#calBody').innerHTML = html;

    var draw = function () {
      var today = isoToday(), f = S.norm(sel.f);
      var list = mine.filter(function (e) {
        return (!st.calCat || e.category === st.calCat) &&
          (!f || S.norm([e.name, e.place, e.country, e.series].join(' ')).indexOf(f) >= 0);
      });
      var seasons = list.filter(function (e) { return e.sport === 'volley' && e.category === 'gr' && !e.end_date && e.source === 'eope'; });
      var dated = list.filter(function (e) { return seasons.indexOf(e) < 0 && e.start_date; });
      var past = dated.filter(function (e) { return (e.end_date || e.start_date) < today; }).reverse();
      var next = dated.filter(function (e) { return (e.end_date || e.start_date) >= today; });
      var out = '';
      if (seasons.length) {
        out += '<h3 class="group">Πρωταθλήματα σεζόν</h3><div class="list">' + seasons.map(function (e) {
          return evRow(e, e.start_date ? 'Αγωνιστική ' + dm(e.start_date) : 'Σεζόν');
        }).join('') + '</div>';
      }
      out += byMonth(next) || '<p class="muted">Δεν υπάρχουν προγραμματισμένες διοργανώσεις' + (f ? ' για το φίλτρο' : '') + '.</p>';
      if (past.length) {
        out += '<button class="btn ghost small" id="calPastBtn">' + (st.calPast ? 'Απόκρυψη' : 'Εμφάνιση') + ' προηγούμενων (' + past.length + ')</button>';
        if (st.calPast) out += '<div class="cal-past">' + byMonth(past) + '</div>';
      }
      $('#calList').innerHTML = out;
      var pb = $('#calPastBtn'); if (pb) pb.onclick = function () { st.calPast = !st.calPast; draw(); };
    };
    draw();
    $('#calFlt').oninput = function () { sel.f = this.value.trim(); draw(); };
    bindCalAdmin(sp);
  }

  function byMonth(list) {
    var html = '', cur = '';
    list.forEach(function (e) {
      var k = e.start_date.slice(0, 7);
      if (k !== cur) {
        if (cur) html += '</div>';
        cur = k;
        html += '<h3 class="group">' + MONTHS[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4) + '</h3><div class="list">';
      }
      html += evRow(e);
    });
    return html ? html + '</div>' : '';
  }

  function evRow(e, dateLabel) {
    var meta = '<span class="chip" style="--cc:' + CAT_COLORS[e.category] + '">' + CATS[e.category] + '</span>';
    if (e.series && e.series !== e.name) meta += '<span>' + esc(e.series) + '</span>';
    var where = [e.place, e.country].filter(Boolean).join(', ');
    if (where) meta += '<span>' + esc(where) + '</span>';
    if (GENDER[e.gender]) meta += '<span>' + GENDER[e.gender] + '</span>';
    var box = e.start_date && !dateLabel
      ? '<span class="ev-date" style="--cc:' + CAT_COLORS[e.category] + '"><b>' + +e.start_date.slice(8, 10) + '</b><small>' + MON_SHORT[+e.start_date.slice(5, 7) - 1] + '</small></span>'
      : '<span class="ev-date" style="--cc:' + CAT_COLORS[e.category] + '"><small>' + (e.sport === 'volley' ? 'ΣΕΖΟΝ' : '—') + '</small></span>';
    var inner = box + '<span class="doc-main"><span class="doc-title">' + esc(e.name) + '</span>' +
      '<span class="doc-meta"><span class="ev-when">' + esc(dateLabel || dateRange(e)) + '</span>' + meta + '</span></span>';
    var row = e.url
      ? '<a class="doc-row ev' + (e.hidden ? ' ev-hidden' : '') + '" href="' + esc(e.url) + '" target="_blank" rel="noopener">' + inner + '</a>'
      : '<div class="doc-row ev' + (e.hidden ? ' ev-hidden' : '') + '">' + inner + '</div>';
    if (!(st.profile && st.profile.is_admin)) return row;
    return '<div class="doc-wrap">' + row + '<button type="button" class="rm" data-evhide="' + esc(e.id) + '" title="' +
      (e.hidden ? 'Επαναφορά' : 'Απόκρυψη') + '" aria-label="' + (e.hidden ? 'Επαναφορά' : 'Απόκρυψη') + '">' +
      (e.hidden ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>'
                : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/></svg>') +
      '</button>' + (e.source === 'manual' ? '<button type="button" class="rm" data-evdel="' + esc(e.id) + '" title="Διαγραφή" aria-label="Διαγραφή"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>' : '') + '</div>';
  }

  function calAddForm(sp) {
    return '<details class="lib-det cal-add"><summary>Προσθήκη διοργάνωσης</summary><form id="calAdd" class="cal-form">' +
      '<input name="name" required placeholder="Όνομα διοργάνωσης">' +
      '<select name="category">' + ['gr', 'cev', 'zonal', 'fivb'].map(function (c) { return '<option value="' + c + '">' + CATS[c] + '</option>'; }).join('') + '</select>' +
      '<select name="gender"><option value="MW">Άνδρες & Γυναίκες</option><option value="M">Άνδρες</option><option value="W">Γυναίκες</option><option value="">—</option></select>' +
      '<label>Από <input type="date" name="start_date" required></label><label>Έως <input type="date" name="end_date"></label>' +
      '<input name="place" placeholder="Πόλη"><input name="country" placeholder="Χώρα" value="GR">' +
      '<input name="series" placeholder="Σειρά / κατηγορία (προαιρετικό)"><input name="url" type="url" placeholder="Σύνδεσμος (προαιρετικό)">' +
      '<button class="btn small" type="submit">Αποθήκευση (' + sportName(sp) + ')</button></form></details>';
  }

  function bindCalAdmin(sp) {
    if (!st.profile.is_admin) return;
    var f = $('#calAdd');
    if (f) f.onsubmit = async function (ev) {
      ev.preventDefault();
      var o = { sport: sp, source: 'manual' };
      new FormData(f).forEach(function (v, k) { v = String(v).trim(); o[k] = v || null; });
      o.gender = o.gender || null;
      o.id = 'manual-' + Date.now().toString(36);
      var r = await st.sb.from('events').insert(o);
      if (r.error) { toast('Σφάλμα: ' + r.error.message); return; }
      st.events = null; toast('Προστέθηκε'); renderCalendar();
    };
    $('#calList').onclick = async function (ev) {
      var h = ev.target.closest('[data-evhide]'), d = ev.target.closest('[data-evdel]');
      if (!h && !d) return;
      ev.preventDefault();
      var id = (h || d).dataset[h ? 'evhide' : 'evdel'];
      var e = st.events.filter(function (x) { return x.id === id; })[0];
      if (!e) return;
      var r;
      if (d) {
        if (!confirm('Διαγραφή της «' + e.name + '»;')) return;
        r = await st.sb.from('events').delete().eq('id', id);
        if (!r.error) st.events = st.events.filter(function (x) { return x.id !== id; });
      } else {
        var nv = !e.hidden;
        r = await st.sb.from('events').update({ hidden: nv }).eq('id', id);
        if (!r.error) e.hidden = nv;
      }
      if (r.error) { toast('Σφάλμα: ' + r.error.message); return; }
      toast(d ? 'Διαγράφηκε' : (e.hidden ? 'Κρύφτηκε από τους χρήστες' : 'Εμφανίζεται ξανά'));
      renderCalendar();
    };
  }

  async function renderAdmin() {
    app.innerHTML = '<div id="libBody"></div>' + footLinks(); bindFoot();
    var body = $('#libBody');
    body.innerHTML = '<div class="lib-loading">Φόρτωση…</div>';
    var p = await st.sb.from('profiles').select('*').order('created_at', { ascending: false });
    var r = await st.sb.from('runs').select('id,started_at,finished_at,ok,summary,report').order('id', { ascending: false }).limit(1);
    var users = p.data || [], run = r.data && r.data[0];
    var aa = await st.sb.rpc('get_auto_approve'), auto = !!(aa && aa.data);
    var html = '<div class="lib-admin"><h1>Διαχείριση</h1><div class="lib-admin-h"><h2>Χρήστες</h2><button class="lib-link" id="libBack">‹ Πίσω στα έγγραφα</button></div>';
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

    var ex = await st.sb.from('excluded_docs').select('url,source,title,created_at').order('created_at', { ascending: false });
    var exl = ex.data || [];
    html += '<h2>Αφαιρεμένα έγγραφα (' + exl.length + ')</h2>' + (exl.length
      ? '<div class="list">' + exl.map(function (x) {
          return '<div class="doc-row"><span class="doc-main"><span class="doc-title">' + esc(x.title || x.url) + '</span>' +
            '<span class="doc-meta"><span>' + esc(SOURCES[x.source] || x.source || '') + '</span><span>αφαιρέθηκε ' + fmtDate(x.created_at) + '</span></span></span>' +
            '<button type="button" class="btn ghost small" data-restore="' + esc(x.url) + '">Επαναφορά</button></div>';
        }).join('') + '</div><p class="lib-small">Όσα επαναφέρεις ξαναμπαίνουν με την επόμενη ενημέρωση (κάθε πρωί).</p>'
      : '<p class="lib-small">Κανένα. Για να αφαιρέσεις ένα έγγραφο, πάτα το καλαθάκι δίπλα του στη λίστα.</p>');

    if (run) {
      html += '<h2>Τελευταίος έλεγχος site — ' + fmtDate(run.started_at) + (run.ok ? '' : ' <span class="lib-bad">(με σφάλματα)</span>') + '</h2>';
      html += '<table class="lib-table"><tr><th>Φορέας</th><th>Βρέθηκαν</th><th>Κρατήθηκαν</th><th>Νέα</th><th>Αλλαγές</th><th>Αφαιρέθηκαν</th><th></th></tr>' +
        Object.keys(run.summary || {}).map(function (k) {
          var x = run.summary[k];
          if (k === 'calendar') {
            var fd = x.feeds || {};
            return '<tr><td>Ημερολόγιο</td><td colspan="5"><small>' + Object.keys(fd).map(function (f) {
              return esc(f) + ': ' + (fd[f].ok ? fd[f].count : '<span class="lib-bad" title="' + esc(fd[f].error || '') + '">σφάλμα</span>');
            }).join(' · ') + '</small></td><td>' + (x.ok ? '✓' : '<span class="lib-bad">σφάλμα</span>') + '</td></tr>';
          }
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
    body.querySelectorAll('[data-restore]').forEach(function (b) {
      b.onclick = async function () {
        var r2 = await st.sb.rpc('restore_document', { p_url: b.dataset.restore });
        if (r2.error) toast('Σφάλμα: ' + r2.error.message); else { toast('Θα επανέλθει στην επόμενη ενημέρωση'); renderAdmin(); }
      };
    });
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
