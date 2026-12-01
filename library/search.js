/* Έξυπνη αναζήτηση: κανονικοποίηση, «ρίζες» λέξεων, συνώνυμα, απόσπασμα με τονισμό.
   Καθαρές συναρτήσεις — χρησιμοποιούνται από το library.js (και από τα tests). */
(function (root) {
  'use strict';

  // Ένας χαρακτήρας → ένας χαρακτήρας (ίδιο μήκος), ώστε οι θέσεις να αντιστοιχούν στο αρχικό κείμενο.
  function normChar(c) {
    var d = c.normalize('NFD').replace(/[̀-ͯ]/g, '');
    d = (d || c).toLowerCase();
    if (d.length !== 1) d = d.charAt(0) || c;
    return d === 'ς' ? 'σ' : d;
  }
  function norm(s) {
    s = String(s || '');
    var out = '';
    for (var i = 0; i < s.length; i++) out += normChar(s[i]);
    return out;
  }

  var STOP = new Set(('και του της το τα των τον την τη στο στη στην στον στα στουσ στισ σε για με να ο η οι ' +
    'απο ή η αν δεν θα που πωσ ειναι εχει ενα μια ενασ the of a an and or in on to for is are be by with at ' +
    'from as it this that if not no').split(' '));

  // Απλό «κόψιμο» καταλήξεων: ταιριάζει κλίσεις (κλήρωση/κλήρωσης/κληρώσεις, referee/referees).
  var GR_END = ['ουσ', 'εισ', 'εων', 'ησ', 'ων', 'ου', 'οσ', 'ασ', 'εσ', 'ια', 'ιο', 'ιεσ', 'α', 'η', 'ο', 'ι', 'ε', 'υ', 'σ'];
  var EN_END = ['ing', 'ed', 'es', 's'];
  function stem(w) {
    if (/[α-ω]/.test(w)) {
      if (w.length < 5) return w;
      var ends = GR_END.slice().sort(function (a, b) { return b.length - a.length; });
      for (var i = 0; i < ends.length; i++) {
        var e = ends[i];
        if (w.length - e.length >= 4 && w.slice(-e.length) === e) return w.slice(0, -e.length);
      }
      return w;
    }
    if (w.length < 5) return w;
    for (var j = 0; j < EN_END.length; j++) {
      var en = EN_END[j];
      if (w.length - en.length >= 4 && w.slice(-en.length) === en) return w.slice(0, -en.length);
    }
    return w;
  }

  function words(s) {
    return norm(s).split(/[^a-z0-9α-ω]+/).filter(function (w) { return w && !STOP.has(w); });
  }

  // Ομάδες συνωνύμων σε κανονικοποιημένη μορφή: [[ [λέξεις...] , ... ]]
  function prepareSynonyms(groups) {
    return (groups || []).map(function (g) {
      return g.map(function (phrase) { return words(phrase).map(stem); }).filter(function (p) { return p.length; });
    });
  }

  function samePhrase(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  /* Μετατρέπει την ερώτηση του χρήστη σε tsquery για τη βάση.
     - λέξεις → πρόθεμα (κληρωσ:*)
     - "φράση σε εισαγωγικά" → διαδοχικές λέξεις (<->)
     - συνώνυμα → εναλλακτικές (|)
     mode: 'and' (όλες οι έννοιες) ή 'or' (οποιαδήποτε) */
  function buildQuery(input, synGroups, mode) {
    var syn = synGroups || [];
    var concepts = [];            // κάθε έννοια = λίστα εναλλακτικών φράσεων (κάθε φράση = λίστα stems)
    var text = String(input || '');
    var phraseRx = /"([^"]+)"/g, m;
    var used = [];
    while ((m = phraseRx.exec(text))) {
      var ph = words(m[1]).map(stem);
      if (ph.length) concepts.push([ph]);
      used.push(m[0]);
    }
    used.forEach(function (u) { text = text.replace(u, ' '); });
    var ws = words(text).map(stem);

    // Πρώτα πολυλεκτικά συνώνυμα (π.χ. «φύλλο αγώνα», «τάιμ άουτ»), μετά μονές λέξεις.
    var i = 0;
    while (i < ws.length) {
      var matched = null, len = 0;
      for (var g = 0; g < syn.length; g++) {
        for (var p = 0; p < syn[g].length; p++) {
          var phr = syn[g][p];
          if (phr.length > len && phr.length <= ws.length - i && samePhrase(phr, ws.slice(i, i + phr.length))) {
            matched = syn[g]; len = phr.length;
          }
        }
      }
      if (matched) { concepts.push(matched); i += len; }
      else { concepts.push([[ws[i]]]); i += 1; }
    }
    if (!concepts.length) return { tsquery: '', terms: [] };

    var terms = [];
    function phraseToTs(ph) {
      ph.forEach(function (w) { terms.push(w); });
      var parts = ph.map(function (w) { return w.replace(/[^a-z0-9α-ω]/g, '') + ':*'; });
      return parts.length > 1 ? '(' + parts.join(' <-> ') + ')' : parts[0];
    }
    var groups = concepts.map(function (alts) {
      var uniq = [];
      alts.forEach(function (a) { if (!uniq.some(function (u) { return samePhrase(u, a); })) uniq.push(a); });
      var ts = uniq.map(phraseToTs);
      return ts.length > 1 ? '(' + ts.join(' | ') + ')' : ts[0];
    });
    return { tsquery: groups.join(mode === 'or' ? ' | ' : ' & '), terms: Array.from(new Set(terms)) };
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* Βρίσκει το καλύτερο σημείο του κειμένου και επιστρέφει HTML με <mark>. */
  function snippet(content, terms, width) {
    width = width || 260;
    var text = String(content || '').replace(/\s+/g, ' ');
    var n = norm(text);
    var hits = [];
    (terms || []).forEach(function (t) {
      if (!t) return;
      var rx = new RegExp('(^|[^a-z0-9α-ω])(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[a-z0-9α-ω]*)', 'g');
      var mm;
      while ((mm = rx.exec(n))) {
        var start = mm.index + mm[1].length;
        hits.push([start, start + mm[2].length, t]);
        if (hits.length > 400) break;
      }
    });
    if (!hits.length) return escapeHtml(text.slice(0, width)) + (text.length > width ? '…' : '');
    hits.sort(function (a, b) { return a[0] - b[0]; });

    // Παράθυρο με τους περισσότερους διαφορετικούς όρους
    var best = 0, bestScore = -1;
    for (var i = 0; i < hits.length; i++) {
      var seen = {}, score = 0;
      for (var j = i; j < hits.length && hits[j][0] < hits[i][0] + width * 0.8; j++) {
        if (!seen[hits[j][2]]) { seen[hits[j][2]] = 1; score += 10; } else score += 1;
      }
      if (score > bestScore) { bestScore = score; best = i; }
    }
    var from = Math.max(0, hits[best][0] - Math.floor(width * 0.25));
    var sp = text.lastIndexOf(' ', from);
    if (sp > from - 30 && sp >= 0) from = sp + 1;
    var to = Math.min(text.length, from + width);
    var sp2 = text.indexOf(' ', to);
    if (sp2 > 0 && sp2 < to + 30) to = sp2;

    var html = '', pos = from;
    hits.forEach(function (h) {
      if (h[0] < pos || h[1] > to) return;
      html += escapeHtml(text.slice(pos, h[0])) + '<mark>' + escapeHtml(text.slice(h[0], h[1])) + '</mark>';
      pos = h[1];
    });
    html += escapeHtml(text.slice(pos, to));
    return (from > 0 ? '…' : '') + html + (to < text.length ? '…' : '');
  }

  var api = { norm: norm, stem: stem, words: words, prepareSynonyms: prepareSynonyms,
              buildQuery: buildQuery, snippet: snippet, escapeHtml: escapeHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LibSearch = api;
})(typeof self !== 'undefined' ? self : this);
