/* GRUZZOLO — app mobile (PWA). Dati da Google Apps Script (Enable Banking) o modalità demo. */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var LS_CFG = 'gruzzolo_cfg', LS_CACHE = 'gruzzolo_cache', LS_DEMO = 'gruzzolo_demo';
  var MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

  var S = {
    cfg: load(LS_CFG, { url: '', token: '', demo: false }),
    tx: [], regole: [], stato: null,
    tab: 'home', periodo: null, filtroMacro: '', filtroCat: '', cerca: '', caricamento: false
  };

  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function eur(n, dec) { var d = dec == null ? (Math.abs(n) >= 1000 ? 0 : 2) : dec; return (n < 0 ? '−' : '') + '€ ' + Math.abs(n).toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function eur0(n) { return eur(n, 0); }
  function toast(m) { var t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2600); }
  function cat(id) { return Cat.BY_ID[id] || Cat.BY_ID.da_classificare; }
  function macro(id) { return Cat.MACRO_BY_ID[cat(id).macro]; }
  function ym(d) { return d.slice(0, 7); }
  function nomeMese(k) { var p = k.split('-'); return MESI[+p[1] - 1] + ' ' + p[0]; }

  /* ---------------------------------------------------------------- DATI */
  function daArray(a) {
    return { id: a[0], data: a[1], ora: a[2], importo: +a[3], desc: a[4], esercente: a[5], chiave: a[6], cat: a[7], fonte: a[8], canale: a[9], origine: a[10], conto: a[11] };
  }
  function avvia() {
    if (S.cfg.demo) { var d = load(LS_DEMO, null); if (!d) d = creaDemo(); S.tx = d.tx; S.regole = d.regole; S.stato = { stato: 'demo' }; render(); return; }
    var c = load(LS_CACHE, null);
    if (c) { S.tx = c.tx || []; S.regole = c.regole || []; S.stato = c.stato; }
    render();
    if (S.cfg.url && S.cfg.token) scarica();
  }
  function api(params) {
    var u = S.cfg.url + (S.cfg.url.indexOf('?') >= 0 ? '&' : '?') + 'token=' + encodeURIComponent(S.cfg.token) + '&' + params;
    return fetch(u, { redirect: 'follow' }).then(function (r) { return r.json(); }).then(function (j) { if (!j.ok) throw new Error(j.error || 'errore'); return j; });
  }
  function post(action, dati) {
    var b = Object.assign({ token: S.cfg.token, action: action }, dati || {});
    return fetch(S.cfg.url, { method: 'POST', body: JSON.stringify(b), redirect: 'follow' })
      .then(function (r) { return r.json(); }).then(function (j) { if (!j.ok) throw new Error(j.error || 'errore'); return j; });
  }
  function scarica() {
    S.caricamento = true; spinner(true);
    return api('action=data').then(function (j) {
      S.tx = (j.movimenti || []).map(daArray); S.regole = j.regole || []; S.stato = j.stato;
      save(LS_CACHE, { tx: S.tx, regole: S.regole, stato: S.stato, quando: Date.now() });
      if (!S.tx.length && S.stato && S.stato.errore) toast('La banca ha dato un errore: guarda Impostazioni');
      else if (!S.tx.length) toast('Collegato, ma ancora 0 movimenti: tocca “Aggiorna ora”');
      render();
    }).catch(function (e) { toast(/Unexpected token|JSON/.test(e.message) ? 'Il backend non risponde in JSON: controlla l\'URL /exec e che l\'accesso sia “Chiunque”' : 'Errore: ' + e.message); })
      .then(function () { S.caricamento = false; spinner(false); });
  }
  function syncBanca() {
    if (S.cfg.demo) { toast('Modalità demo: niente da sincronizzare'); return; }
    if (!S.cfg.url) { vai('set'); toast('Prima collega il backend'); return; }
    spinner(true);
    api('action=sync').then(function (j) { toast(j.nuovi ? j.nuovi + ' nuovi movimenti' : 'Nessun movimento nuovo'); return scarica(); })
      .catch(function (e) { toast('Sync: ' + e.message); spinner(false); });
  }
  function spinner(on) { $('#btnSync').innerHTML = on ? '<span class="spin">⟳</span>' : '⟳'; }
  function salvaDemo() { save(LS_DEMO, { tx: S.tx, regole: S.regole }); }

  /* ---------------------------------------------------------------- PERIODI */
  function mesiDisponibili() {
    var s = {}; S.tx.forEach(function (t) { s[ym(t.data)] = 1; });
    return Object.keys(s).sort().reverse();
  }
  function periodoDefault() {
    var m = mesiDisponibili(); if (!m.length) return 'all';
    var ora = new Date(); var cur = ora.getFullYear() + '-' + String(ora.getMonth() + 1).padStart(2, '0');
    return 'm:' + (m.indexOf(cur) >= 0 ? cur : m[0]);
  }
  function filtroPeriodo(p) {
    var m = mesiDisponibili();
    if (p === 'all') return { mesi: m, test: function () { return true; }, n: Math.max(1, m.length), etichetta: 'Tutto' };
    if (p === '3m' || p === '12m') {
      var k = p === '3m' ? 3 : 12; var sel = m.slice(0, k);
      return { mesi: sel, test: function (t) { return sel.indexOf(ym(t.data)) >= 0; }, n: Math.max(1, sel.length), etichetta: 'Ultimi ' + k + ' mesi' };
    }
    var mm = p.slice(2);
    return { mesi: [mm], test: function (t) { return ym(t.data) === mm; }, n: 1, etichetta: nomeMese(mm) };
  }
  function contaInTotali(t) { return cat(t.cat).tipo !== 'excl'; }
  function totali(lista) {
    var r = { entrate: 0, uscite: 0, need: 0, want: 0, other: 0, perCat: {}, perMacro: {}, online: 0, negozio: 0 };
    lista.forEach(function (t) {
      if (!contaInTotali(t)) return;
      var c = cat(t.cat);
      if (t.importo > 0) { r.entrate += t.importo; return; }
      var a = -t.importo;
      r.uscite += a;
      if (c.tipo === 'income') return;
      r[c.tipo === 'need' ? 'need' : c.tipo === 'want' ? 'want' : 'other'] += a;
      r.perCat[c.id] = (r.perCat[c.id] || 0) + a;
      r.perMacro[c.macro] = (r.perMacro[c.macro] || 0) + a;
      if (t.canale === 'online') r.online += a; else if (t.canale === 'negozio') r.negozio += a;
    });
    return r;
  }

  /* ---------------------------------------------------------------- RENDER */
  function vai(tab) { S.tab = tab; document.querySelectorAll('nav button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === tab); }); render(); window.scrollTo(0, 0); }
  function render() {
    if (!S.periodo || (S.periodo.indexOf('m:') === 0 && mesiDisponibili().indexOf(S.periodo.slice(2)) < 0)) S.periodo = periodoDefault();
    var v = $('#view'), h = banner();
    if (S.tab === 'set') h += vistaImpostazioni();
    else if (!S.tx.length) h += vistaVuota();
    else if (S.tab === 'home') h += vistaHome();
    else if (S.tab === 'mov') h += vistaMovimenti();
    else if (S.tab === 'abb') h += vistaRicorrenti();
    else if (S.tab === 'tips') h += vistaConsigli();
    v.innerHTML = h;
  }
  function banner() {
    var st = S.stato;
    if (S.cfg.demo) return '<div class="banner">🧪 Modalità demo con dati finti. Collega la banca in Impostazioni.</div>';
    if (!st) return '';
    if (st.stato === 'scaduto') return '<div class="banner bad">⚠️ Il consenso isybank è scaduto. <a href="#" data-act="connect" style="color:inherit;font-weight:700">Rinnovalo ora</a></div>';
    if (st.scadenza) {
      var gg = Math.round((new Date(st.scadenza) - new Date()) / 86400000);
      if (gg <= 14) return '<div class="banner">⏳ Il collegamento a isybank scade tra ' + Math.max(0, gg) + ' giorni. <a href="#" data-act="connect" style="color:inherit;font-weight:700">Rinnova</a></div>';
    }
    return '';
  }
  function vistaVuota() {
    return '<div class="empty"><div class="big">🐷</div><h2>Ancora nessun movimento</h2><p>Collega isybank in Impostazioni, oppure prova subito con i dati demo.</p>' +
      '<div class="btns" style="justify-content:center"><button class="btn" data-act="tab" data-tab="set">Collega la banca</button><button class="btn sec" data-act="demo-on">Prova la demo</button></div></div>';
  }
  function chipsPeriodo() {
    var m = mesiDisponibili().slice(0, 12), h = '<div class="chips">';
    [['3m', '3 mesi'], ['12m', '12 mesi'], ['all', 'Tutto']].forEach(function (p) { h += '<button class="chip' + (S.periodo === p[0] ? ' on' : '') + '" data-act="periodo" data-p="' + p[0] + '">' + p[1] + '</button>'; });
    m.forEach(function (k) { h += '<button class="chip' + (S.periodo === 'm:' + k ? ' on' : '') + '" data-act="periodo" data-p="m:' + k + '">' + nomeMese(k) + '</button>'; });
    return h + '</div>';
  }

  // ---------- HOME
  function vistaHome() {
    var P = filtroPeriodo(S.periodo), lista = S.tx.filter(P.test), T = totali(lista);
    var risp = T.entrate - T.uscite, tasso = T.entrate > 0 ? risp / T.entrate : 0;
    var h = chipsPeriodo();
    h += '<div class="card"><div class="kpis">' +
      kpi('Entrate', eur(T.entrate), 'pos') + kpi('Uscite', eur(T.uscite), 'neg') +
      kpi('Risparmio', eur(risp), risp >= 0 ? 'pos' : 'neg') + kpi('Tasso di risparmio', T.entrate ? Math.round(tasso * 100) + '%' : '—', tasso >= .2 ? 'pos' : tasso < 0 ? 'neg' : '') +
      '</div>' + (P.n > 1 ? '<div class="row" style="margin-top:10px"><span>Media mensile uscite</span><span>' + eur(T.uscite / P.n) + '</span></div>' : '') + '</div>';

    // donut per macro
    var macro = Object.keys(T.perMacro).map(function (k) { return { id: k, v: T.perMacro[k] }; }).sort(function (a, b) { return b.v - a.v; });
    var tot = macro.reduce(function (s, x) { return s + x.v; }, 0);
    h += '<div class="card"><h3>Dove vanno i soldi <span class="sub">tocca una voce</span></h3><div class="donut-wrap">' + donut(macro.map(function (m) { return { v: m.v, c: Cat.MACRO_BY_ID[m.id].colore }; }), eur0(tot), 'spese') + '<div class="legend">';
    macro.forEach(function (m) {
      var M = Cat.MACRO_BY_ID[m.id];
      h += '<div class="lg" data-act="drill" data-m="' + m.id + '"><i style="background:' + M.colore + '"></i><span>' + M.emoji + ' ' + M.nome + '</span><em>' + Math.round(m.v / tot * 100) + '%</em></div>';
    });
    h += '</div></div></div>';

    // dettaglio sottocategorie (top 12)
    var subs = Object.keys(T.perCat).map(function (k) { return { id: k, v: T.perCat[k] }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 12);
    var max = subs.length ? subs[0].v : 1;
    h += '<div class="card"><h3>Categorie dettagliate</h3>';
    subs.forEach(function (s) {
      var c = cat(s.id), M = Cat.MACRO_BY_ID[c.macro];
      h += '<div class="bar-row" data-act="filtra-cat" data-c="' + s.id + '" style="cursor:pointer"><span class="t">' + M.emoji + ' ' + esc(c.nome) + '</span><div class="bar"><i style="width:' + (s.v / max * 100) + '%;background:' + M.colore + '"></i></div><b>' + eur0(s.v) + '</b></div>';
    });
    h += '</div>';

    // necessarie / voluttuarie
    var tn = T.need + T.want + T.other || 1;
    h += '<div class="card"><h3>Necessarie vs “sfizi”</h3><div class="stack"><i style="width:' + (T.need / tn * 100) + '%;background:#14b8a6"></i><i style="width:' + (T.want / tn * 100) + '%;background:#f97316"></i><i style="width:' + (T.other / tn * 100) + '%;background:#64748b"></i></div>' +
      '<div class="row"><span>🟢 Necessarie ' + eur0(T.need) + '</span><span>🟠 Sfizi ' + eur0(T.want) + '</span><span>⚪ Altro ' + eur0(T.other) + '</span></div>' +
      '<p class="sub" style="margin:8px 0 0">“Altro” = prelievi, bonifici e ricariche: la banca non dice per cosa li hai usati.</p></div>';

    // online vs negozio
    var on = T.online + T.negozio || 1;
    h += '<div class="card"><h3>Online vs negozio</h3><div class="stack"><i style="width:' + (T.online / on * 100) + '%;background:#ec4899"></i><i style="width:' + (T.negozio / on * 100) + '%;background:#3b82f6"></i></div>' +
      '<div class="row"><span>🛒 Online ' + eur0(T.online) + ' (' + Math.round(T.online / on * 100) + '%)</span><span>🏪 Negozio ' + eur0(T.negozio) + '</span></div></div>';

    // pasti
    var pasti = { colazione_bar: [0, 0], pranzo: [0, 0], cena: [0, 0], pasto_fuori: [0, 0], delivery: [0, 0], spesa: [0, 0] };
    lista.forEach(function (t) { if (pasti[t.cat] && t.importo < 0) { pasti[t.cat][0]++; pasti[t.cat][1] -= t.importo; } });
    h += '<div class="card"><h3>Cibo nel dettaglio</h3>';
    Object.keys(pasti).forEach(function (k) {
      if (!pasti[k][0]) return;
      h += '<div class="row" style="margin:6px 0;color:var(--tx)"><span>' + esc(cat(k).nome) + ' <span class="sub">×' + pasti[k][0] + '</span></span><span>' + eur(pasti[k][1]) + ' <span class="sub">(media ' + eur(pasti[k][1] / pasti[k][0]) + ')</span></span></div>';
    });
    h += '</div>';

    // andamento mensile
    h += '<div class="card"><h3>Andamento mensile</h3>' + barreMensili() + '</div>';
    return h;
  }
  function kpi(t, v, cls) { return '<div class="kpi"><small>' + t + '</small><b class="' + (cls || '') + '">' + v + '</b></div>'; }
  function donut(parti, centro, sotto) {
    var tot = parti.reduce(function (s, p) { return s + p.v; }, 0) || 1, r = 52, C = 2 * Math.PI * r, off = 0, h = '';
    parti.forEach(function (p) {
      var l = p.v / tot * C;
      h += '<circle r="' + r + '" cx="70" cy="70" fill="none" stroke="' + p.c + '" stroke-width="22" stroke-dasharray="' + Math.max(0, l - 1.5) + ' ' + (C - l + 1.5) + '" stroke-dashoffset="' + (-off) + '" transform="rotate(-90 70 70)"/>';
      off += l;
    });
    return '<svg width="140" height="140" viewBox="0 0 140 140" style="flex:none"><circle r="52" cx="70" cy="70" fill="none" stroke="#1c2645" stroke-width="22"/>' + h +
      '<text x="70" y="68" text-anchor="middle" fill="#e8ecf8" font-size="17" font-weight="700">' + esc(centro) + '</text><text x="70" y="86" text-anchor="middle" fill="#8f9bbd" font-size="11">' + sotto + '</text></svg>';
  }
  function barreMensili() {
    var m = mesiDisponibili().slice(0, 6).reverse();
    if (!m.length) return '';
    var dati = m.map(function (k) { var T = totali(S.tx.filter(function (t) { return ym(t.data) === k; })); return { k: k, e: T.entrate, u: T.uscite }; });
    var max = Math.max.apply(null, dati.map(function (d) { return Math.max(d.e, d.u); })) || 1;
    var W = 320, H = 150, bw = W / m.length, h = '';
    dati.forEach(function (d, i) {
      var x = i * bw + bw * .18, w = bw * .3;
      var he = d.e / max * (H - 30), hu = d.u / max * (H - 30);
      h += '<rect x="' + x + '" y="' + (H - 18 - he) + '" width="' + w + '" height="' + he + '" rx="3" fill="#10b981"/>';
      h += '<rect x="' + (x + w + 3) + '" y="' + (H - 18 - hu) + '" width="' + w + '" height="' + hu + '" rx="3" fill="#fb7185"/>';
      h += '<text x="' + (i * bw + bw / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + MESI[+d.k.slice(5) - 1] + '</text>';
    });
    return '<svg class="svgbars" viewBox="0 0 ' + W + ' ' + H + '" width="100%">' + h + '</svg><div class="row"><span>🟩 Entrate</span><span>🟥 Uscite</span></div>';
  }

  // ---------- MOVIMENTI
  function vistaMovimenti() {
    var P = filtroPeriodo(S.periodo);
    var q = S.cerca.toLowerCase();
    var lista = S.tx.filter(function (t) {
      if (!P.test(t)) return false;
      if (S.filtroMacro && cat(t.cat).macro !== S.filtroMacro) return false;
      if (S.filtroCat && t.cat !== S.filtroCat) return false;
      if (q && (t.desc + ' ' + t.esercente + ' ' + cat(t.cat).nome).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) { return (b.data + b.ora).localeCompare(a.data + a.ora); });
    var h = chipsPeriodo();
    h += '<div style="margin:10px 0"><input type="search" id="cerca" placeholder="Cerca esercente o categoria…" value="' + esc(S.cerca) + '"></div>';
    h += '<div class="chips"><button class="chip' + (!S.filtroMacro && !S.filtroCat ? ' on' : '') + '" data-act="fm" data-m="">Tutte</button>';
    if (S.filtroCat) h += '<button class="chip on" data-act="fm" data-m="">' + esc(cat(S.filtroCat).nome) + ' ✕</button>';
    Cat.MACRO.forEach(function (M) { h += '<button class="chip' + (S.filtroMacro === M.id ? ' on' : '') + '" data-act="fm" data-m="' + M.id + '">' + M.emoji + ' ' + M.nome + '</button>'; });
    h += '</div>';
    var somma = lista.reduce(function (s, t) { return s + (contaInTotali(t) ? t.importo : 0); }, 0);
    h += '<div class="row" style="margin:10px 4px"><span>' + lista.length + ' movimenti</span><span>Saldo ' + eur(somma) + '</span></div>';
    var giorno = '';
    lista.slice(0, 400).forEach(function (t) {
      if (t.data !== giorno) {
        giorno = t.data;
        var d = new Date(t.data + 'T12:00:00');
        h += '<div class="tx-day">' + d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }) + '</div>';
      }
      h += rigaTx(t);
    });
    if (!lista.length) h += '<div class="empty">Nessun movimento con questi filtri.</div>';
    return h;
  }
  function rigaTx(t) {
    var c = cat(t.cat), M = Cat.MACRO_BY_ID[c.macro];
    var b = '';
    if (t.ora) b += '<span class="badge">' + esc(t.ora) + '</span>';
    if (t.canale === 'online') b += '<span class="badge on">online</span>';
    if (t.fonte === 'ai') b += '<span class="badge ai">AI</span>';
    if (t.cat === 'da_classificare') b += '<span class="badge nd">da sistemare</span>';
    return '<div class="tx" data-act="tx" data-id="' + esc(t.id) + '"><div class="em" style="background:' + M.colore + '22">' + M.emoji + '</div><div class="mid"><b>' + esc(t.esercente || t.desc) + '</b><small>' + esc(c.nome) + b + '</small></div><div class="amt ' + (t.importo > 0 ? 'pos' : '') + '">' + (t.importo > 0 ? '+' : '') + eur(t.importo) + '</div></div>';
  }

  // ---------- RICORRENTI / ABBONAMENTI
  function ricorrenti() {
    var gruppi = {};
    S.tx.forEach(function (t) {
      if (t.importo >= 0 || !t.chiave) return;
      var c = cat(t.cat);
      if (c.tipo === 'excl' || t.cat === 'prelievi') return;
      (gruppi[t.chiave] = gruppi[t.chiave] || []).push(t);
    });
    var ultimaData = S.tx.reduce(function (m, t) { return t.data > m ? t.data : m; }, '');
    var out = [];
    Object.keys(gruppi).forEach(function (k) {
      var g = gruppi[k].slice().sort(function (a, b) { return a.data.localeCompare(b.data); });
      var importi = g.map(function (t) { return -t.importo; });
      var med = mediana(importi);
      var abbCat = cat(g[g.length - 1].cat).macro === 'abbonamenti';
      if (g.length < 2) {
        if (abbCat) out.push({ chiave: k, nome: g[0].esercente, cat: g[0].cat, importo: med, mensile: med, freq: 'probabile mensile', n: 1, ultimo: g[0].data, attivo: true, certo: false });
        return;
      }
      var simili = importi.filter(function (a) { return Math.abs(a - med) <= Math.max(1, med * .2); }).length / importi.length;
      if (simili < .7) return;
      var gaps = [];
      for (var i = 1; i < g.length; i++) gaps.push((new Date(g[i].data) - new Date(g[i - 1].data)) / 86400000);
      var gap = mediana(gaps), freq = null, fatt = 0;
      if (gap >= 25 && gap <= 36) { freq = 'mensile'; fatt = 1; }
      else if (gap >= 6 && gap <= 8) { freq = 'settimanale'; fatt = 4.33; }
      else if (gap >= 80 && gap <= 100) { freq = 'trimestrale'; fatt = 1 / 3; }
      else if (gap >= 340 && gap <= 390) { freq = 'annuale'; fatt = 1 / 12; }
      if (!freq) return;
      if (freq === 'settimanale' && !abbCat) return; // il caffè ogni lunedì non è un abbonamento
      var mesiDistinti = {}; g.forEach(function (t) { mesiDistinti[ym(t.data)] = 1; });
      if (freq === 'mensile' && Object.keys(mesiDistinti).length < 2) return;
      var giorniDaUltimo = (new Date(ultimaData) - new Date(g[g.length - 1].data)) / 86400000;
      out.push({ chiave: k, nome: g[g.length - 1].esercente, cat: g[g.length - 1].cat, importo: med, mensile: med * fatt, freq: freq, n: g.length, ultimo: g[g.length - 1].data, attivo: giorniDaUltimo <= gap * 1.6 + 5, certo: true });
    });
    return out.sort(function (a, b) { return (b.attivo - a.attivo) || (b.mensile - a.mensile); });
  }
  function mediana(a) { if (!a.length) return 0; var s = a.slice().sort(function (x, y) { return x - y; }), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function vistaRicorrenti() {
    var R = ricorrenti(), attivi = R.filter(function (r) { return r.attivo; });
    var mese = attivi.reduce(function (s, r) { return s + r.mensile; }, 0);
    var h = '<div class="card"><div class="kpis">' + kpi('Spese ricorrenti / mese', eur(mese), 'neg') + kpi('All\'anno', eur0(mese * 12), 'neg') + '</div>' +
      '<p class="sub" style="margin:10px 0 0">Riconosciute in automatico: stesso esercente, importo simile, cadenza regolare.</p></div>';
    if (!R.length) return h + '<div class="empty">Nessuna spesa ricorrente trovata (servono almeno 2 mesi di movimenti).</div>';
    [['Attive', attivi], ['Forse disdette (nessun addebito recente)', R.filter(function (r) { return !r.attivo; })]].forEach(function (sez) {
      if (!sez[1].length) return;
      h += '<div class="tx-day">' + sez[0] + '</div>';
      sez[1].forEach(function (r) {
        var c = cat(r.cat), M = Cat.MACRO_BY_ID[c.macro];
        h += '<div class="tx" data-act="filtra-chiave" data-k="' + esc(r.chiave) + '"><div class="em" style="background:' + M.colore + '22">' + M.emoji + '</div><div class="mid"><b>' + esc(r.nome) + '</b><small>' + esc(c.nome) + ' · ' + r.freq + (r.certo ? ' · visto ' + r.n + ' volte' : ' · 1 addebito visto') + '</small></div><div style="text-align:right"><div class="amt">' + eur(r.importo) + '</div><small class="sub">' + eur0(r.mensile * 12) + '/anno</small></div></div>';
      });
    });
    return h;
  }

  // ---------- CONSIGLI
  function consigli() {
    var P = filtroPeriodo(S.periodo), lista = S.tx.filter(P.test), T = totali(lista), n = P.n, out = [];
    var mm = function (x) { return x / n; };
    // 1. tasso di risparmio
    if (T.entrate > 0) {
      var tasso = (T.entrate - T.uscite) / T.entrate;
      if (tasso < 0) out.push(['bad', '📉', 'Stai spendendo più di quanto entra', 'Nel periodo sono uscite ' + eur0(T.uscite) + ' contro ' + eur0(T.entrate) + ' di entrate (' + eur0(T.uscite - T.entrate) + ' in più).']);
      else if (tasso < .1) out.push(['warn', '🐷', 'Risparmi solo il ' + Math.round(tasso * 100) + '%', 'Un obiettivo sano è almeno il 20% delle entrate: per te sarebbero circa ' + eur0(mm(T.entrate) * .2) + ' al mese.']);
      else if (tasso >= .2) out.push(['good', '✅', 'Ottimo: risparmi il ' + Math.round(tasso * 100) + '%', 'Sei sopra la soglia del 20%. Valuta di spostare in automatico il risparmio su un conto deposito o un ETF.']);
      else out.push(['info', '🐷', 'Risparmi il ' + Math.round(tasso * 100) + '%', 'Ti mancano circa ' + eur0(mm(T.entrate) * .2 - mm(T.entrate - T.uscite)) + ' al mese per arrivare al 20%.']);
      // 50/30/20
      var pw = T.want / T.entrate;
      if (pw > .3) out.push(['warn', '🎯', 'Gli sfizi pesano il ' + Math.round(pw * 100) + '% delle entrate', 'La regola 50/30/20 suggerisce max 30%. Riportarli lì vale circa ' + eur0(mm(T.want - T.entrate * .3)) + ' al mese.']);
    }
    // 2. top sfizi
    var wants = Object.keys(T.perCat).filter(function (k) { return cat(k).tipo === 'want'; }).map(function (k) { return { k: k, v: T.perCat[k] }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 3);
    if (wants.length) out.push(['info', '🔍', 'I tuoi 3 sfizi principali', wants.map(function (w) { return '<b>' + esc(cat(w.k).nome) + '</b>: ' + eur0(mm(w.v)) + '/mese → tagliando del 30% risparmi ' + eur0(mm(w.v) * .3 * 12) + '/anno'; }).join('<br>')]);
    // 3. pranzi fuori
    var pr = lista.filter(function (t) { return t.cat === 'pranzo' && t.importo < 0; });
    if (pr.length >= 4 * n / 2) {
      var media = -pr.reduce(function (s, t) { return s + t.importo; }, 0) / pr.length;
      var risp = Math.max(0, media - 3) * 8.7;
      out.push(['warn', '🥪', pr.length + ' pranzi fuori (media ' + eur(media) + ')', 'Portandoti il pranzo da casa 2 volte a settimana risparmieresti circa ' + eur0(risp) + ' al mese (' + eur0(risp * 12) + ' all\'anno).']);
    }
    // 4. delivery
    var dl = T.perCat.delivery || 0;
    if (dl > 30 * n) out.push(['warn', '🛵', 'Cibo a domicilio: ' + eur0(mm(dl)) + '/mese', 'Tra consegna e ricarichi il delivery costa il 30-40% in più. Sostituirne metà con la spesa vale circa ' + eur0(mm(dl) * .5 * .6 * 12) + ' all\'anno.']);
    // 5. bar e colazioni
    var bar = lista.filter(function (t) { return t.cat === 'colazione_bar' && t.importo < 0; });
    if (bar.length >= 10 * n) out.push(['info', '☕', bar.length + ' passaggi al bar', 'In totale ' + eur0(-bar.reduce(function (s, t) { return s + t.importo; }, 0)) + '. Piccole cifre che sommate fanno ' + eur0(mm(-bar.reduce(function (s, t) { return s + t.importo; }, 0)) * 12) + ' l\'anno.']);
    // 6. abbonamenti
    var R = ricorrenti().filter(function (r) { return r.attivo; });
    var abb = R.filter(function (r) { return cat(r.cat).macro === 'abbonamenti'; });
    var stream = abb.filter(function (r) { return r.cat === 'streaming'; });
    if (abb.length) out.push([abb.length >= 4 ? 'warn' : 'info', '🔁', abb.length + ' abbonamenti attivi: ' + eur(abb.reduce(function (s, r) { return s + r.mensile; }, 0)) + '/mese', abb.map(function (r) { return esc(r.nome) + ' ' + eur(r.mensile); }).join(' · ') + (stream.length >= 2 ? '<br><b>Hai ' + stream.length + ' servizi di streaming:</b> tenerne uno alla volta e alternarli ti fa risparmiare ' + eur0((stream.reduce(function (s, r) { return s + r.mensile; }, 0) - Math.max.apply(null, stream.map(function (r) { return r.mensile; }))) * 12) + '/anno.' : '')]);
    // 7. piccole spese
    var piccole = lista.filter(function (t) { return t.importo < 0 && t.importo > -10 && cat(t.cat).tipo === 'want'; });
    if (piccole.length >= 15 * n) out.push(['info', '🪙', piccole.length + ' spese sotto i 10 €', 'Sommano ' + eur0(-piccole.reduce(function (s, t) { return s + t.importo; }, 0)) + ' nel periodo. È l\'effetto “tanto sono pochi euro”.']);
    // 8. scommesse
    var sc = -lista.filter(function (t) { return t.cat === 'scommesse'; }).reduce(function (s, t) { return s + t.importo; }, 0);
    var vi = lista.filter(function (t) { return t.cat === 'vincite'; }).reduce(function (s, t) { return s + t.importo; }, 0);
    if (sc > 0) out.push([sc - vi > 20 * n ? 'warn' : 'info', '🎲', 'Scommesse: saldo ' + eur(vi - sc), 'Giocati ' + eur0(sc) + ', incassati ' + eur0(vi) + ' nel periodo.']);
    // 9. online notturni
    var notte = lista.filter(function (t) { return t.importo < 0 && t.canale === 'online' && t.ora && (+t.ora.slice(0, 2) >= 23 || +t.ora.slice(0, 2) < 5); });
    if (notte.length >= 3) out.push(['info', '🌙', notte.length + ' acquisti online di notte', 'Totale ' + eur0(-notte.reduce(function (s, t) { return s + t.importo; }, 0)) + '. Gli acquisti dopo le 23 sono spesso d\'impulso: prova la regola delle 24 ore.']);
    if (T.online > 0 && T.online / (T.online + T.negozio) > .45) out.push(['info', '🛒', 'Il ' + Math.round(T.online / (T.online + T.negozio) * 100) + '% delle spese è online', 'Disattivare il salvataggio della carta sui siti aggiunge un attimo di riflessione prima di pagare.']);
    // 10. picchi rispetto ai 3 mesi precedenti
    if (S.periodo.indexOf('m:') === 0) {
      var mese = S.periodo.slice(2), tutti = mesiDisponibili(), idx = tutti.indexOf(mese), prec = tutti.slice(idx + 1, idx + 4);
      if (prec.length) {
        var Tp = totali(S.tx.filter(function (t) { return prec.indexOf(ym(t.data)) >= 0; }));
        Object.keys(T.perCat).forEach(function (k) {
          if (cat(k).tipo === 'other') return;
          var media = (Tp.perCat[k] || 0) / prec.length, ora = T.perCat[k];
          if (ora > media * 1.4 && ora - media > 25) out.push(['warn', '📈', esc(cat(k).nome) + ': +' + eur0(ora - media) + ' rispetto al solito', 'Questo mese ' + eur0(ora) + ' contro una media di ' + eur0(media) + ' nei ' + prec.length + ' mesi prima.']);
        });
      }
    }
    // 11. weekend
    var we = 0, fe = 0, gw = {}, gf = {};
    lista.forEach(function (t) { if (t.importo >= 0 || cat(t.cat).tipo !== 'want') return; var d = new Date(t.data + 'T12:00:00').getDay(); if (d === 0 || d === 6) { we -= t.importo; gw[t.data] = 1; } else { fe -= t.importo; gf[t.data] = 1; } });
    var nw = Object.keys(gw).length, nf = Object.keys(gf).length;
    if (nw && nf && we / nw > 1.8 * fe / nf) out.push(['info', '📅', 'Nel weekend spendi ' + (we / nw / (fe / nf)).toFixed(1) + '× di più', 'Media sfizi: ' + eur(we / nw) + ' nei giorni di weekend con spese, ' + eur(fe / nf) + ' in settimana.']);
    // 12. da classificare
    var nd = lista.filter(function (t) { return t.cat === 'da_classificare'; }).length;
    if (nd) out.push(['info', '🏷️', nd + ' movimenti da sistemare', 'Tocca un movimento e scegli la categoria: con “applica a tutti” l\'app impara e la prossima volta fa da sola.', 'da_classificare']);
    return out;
  }
  function vistaConsigli() {
    var C = consigli(), h = chipsPeriodo();
    if (!C.length) return h + '<div class="empty">Tutto in ordine nel periodo scelto 👌</div>';
    C.forEach(function (c) {
      h += '<div class="card ins ' + c[0] + '"' + (c[4] ? ' data-act="filtra-cat" data-c="' + c[4] + '" style="cursor:pointer"' : '') + '><div class="ic">' + c[1] + '</div><div><b>' + c[2] + '</b><p>' + c[3] + '</p></div></div>';
    });
    return h;
  }

  // ---------- IMPOSTAZIONI
  function vistaImpostazioni() {
    var st = S.stato || {}, h = '';
    h += '<div class="card"><h3>🏦 Collegamento isybank</h3>';
    if (S.cfg.demo) h += '<p class="sub">Sei in modalità demo.</p><button class="btn sec full" data-act="demo-off">Esci dalla demo</button>';
    else {
      h += '<div class="row"><span>Stato</span><b style="color:var(--tx)">' + esc(st.stato || 'non configurato') + '</b></div>';
      if (st.conti && st.conti.length) h += '<div class="row"><span>Conti</span><span>' + esc(st.conti.join(', ')) + '</span></div>';
      if (st.scadenza) h += '<div class="row"><span>Consenso valido fino al</span><span>' + new Date(st.scadenza).toLocaleDateString('it-IT') + '</span></div>';
      if (st.ultimoSync) h += '<div class="row"><span>Ultimo aggiornamento</span><span>' + new Date(st.ultimoSync).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) + '</span></div>';
      if (st.errore) h += '<div class="banner bad" style="margin-top:10px;font-size:13px;word-break:break-word">Ultimo errore dalla banca:<br>' + esc(st.errore) + '</div>';
      h += '<div class="row"><span>Categorie AI (Groq)</span><span>' + (st.ai ? 'attive' : 'spente') + '</span></div>';
      h += '<div class="btns"><button class="btn" data-act="connect">' + (st.stato === 'collegato' ? 'Rinnova consenso' : 'Collega isybank') + '</button><button class="btn sec" data-act="sync">Aggiorna ora</button></div>';
    }
    h += '</div>';
    h += '<div class="card"><h3>🔌 Backend (Google Apps Script)</h3>' +
      '<label>URL della web app (…/exec)</label><input type="url" id="cfgUrl" value="' + esc(S.cfg.url) + '" placeholder="https://script.google.com/macros/s/…/exec">' +
      '<label>Token</label><input type="password" id="cfgTok" value="' + esc(S.cfg.token) + '" placeholder="dal log di setup()">' +
      '<div class="btns"><button class="btn" data-act="save-cfg">Salva e scarica</button></div></div>';
    h += '<div class="card"><h3>📄 Carica CSV / Excel <span class="sub">di supporto</span></h3><p class="sub" style="margin-top:0">Per recuperare mesi vecchi o se la banca non risponde. I doppioni con i movimenti già arrivati dalla banca vengono saltati.</p><button class="btn sec full" data-act="file">Scegli file .csv o .xlsx</button></div>';
    h += '<div class="card"><h3>🧠 Regole che l\'app ha imparato</h3>';
    if (!S.regole.length) h += '<p class="sub" style="margin:0">Nessuna. Quando correggi una categoria con “applica a tutti” la regola compare qui.</p>';
    S.regole.forEach(function (r) { h += '<div class="row" style="margin:6px 0;color:var(--tx);align-items:center"><span>«' + esc(r.chiave) + '» → ' + esc(cat(r.categoria).nome) + '</span><button class="chip" data-act="del-rule" data-k="' + esc(r.chiave) + '">✕</button></div>'; });
    h += '<div class="btns"><button class="btn sec" data-act="recat">Ricategorizza tutto</button></div></div>';
    h += '<div class="card"><h3>Altro</h3><div class="btns"><button class="btn sec" data-act="export">Esporta CSV</button>' + (S.cfg.demo ? '' : '<button class="btn sec" data-act="demo-on">Prova la demo</button>') + '</div><p class="sub">I dati restano nel tuo Google Sheet e su questo telefono. Nessuna password bancaria passa dall\'app.</p></div>';
    return h;
  }

  /* ---------------------------------------------------------------- BOTTOM SHEET */
  function apriSheet(html) { $('#sheet').innerHTML = '<div class="grab"></div>' + html; $('#sheet').classList.add('open'); $('#sheetBg').classList.add('open'); }
  function chiudiSheet() { $('#sheet').classList.remove('open'); $('#sheetBg').classList.remove('open'); }
  var selCat = null, txAperto = null;
  function apriTx(id) {
    var t = S.tx.filter(function (x) { return x.id === id; })[0]; if (!t) return;
    txAperto = t; selCat = t.cat;
    var h = '<h3 style="margin:0 0 4px">' + esc(t.esercente) + '</h3><div class="sub">' + esc(t.desc) + '</div>' +
      '<div class="row" style="margin:10px 0"><span>' + new Date(t.data + 'T12:00:00').toLocaleDateString('it-IT', { dateStyle: 'full' }) + (t.ora ? ' · ' + t.ora : '') + '</span><b class="' + (t.importo > 0 ? 'pos' : '') + '">' + eur(t.importo) + '</b></div>' +
      '<div class="row"><span>Categoria decisa da</span><span>' + ({ regola: 'una tua regola', dizionario: 'dizionario esercenti', mcc: 'codice esercente (MCC)', ai: 'AI', manuale: 'te', ripiego: 'ipotesi' }[t.fonte] || t.fonte) + ' · ' + (t.canale === 'online' ? 'online' : t.canale === 'negozio' ? 'in negozio' : '') + '</span></div>';
    var entr = t.importo > 0;
    Cat.MACRO.forEach(function (M) {
      var cs = Cat.CATEGORIE.filter(function (c) { return c.macro === M.id && ((c.tipo === 'income') === entr || c.tipo === 'excl'); });
      if (!cs.length) return;
      h += '<div class="mh">' + M.emoji + ' ' + M.nome + '</div><div class="catgrid">';
      cs.forEach(function (c) { h += '<button data-act="pick" data-c="' + c.id + '" class="' + (c.id === selCat ? 'on' : '') + '">' + esc(c.nome) + '</button>'; });
      h += '</div>';
    });
    h += '<label class="switch"><input type="checkbox" id="tutti" checked> Applica a tutti i movimenti di «' + esc(t.chiave) + '» e ricordalo</label>' +
      '<div class="btns"><button class="btn" data-act="save-cat" style="flex:1">Salva</button><button class="btn sec" data-act="close">Annulla</button></div>';
    apriSheet(h);
  }
  function salvaCategoria() {
    var t = txAperto, tutti = $('#tutti').checked, nuova = selCat;
    if (!t || !nuova) return chiudiSheet();
    var applica = function () {
      t.cat = nuova; t.fonte = 'manuale';
      if (tutti && t.chiave) {
        S.regole = S.regole.filter(function (r) { return r.chiave !== t.chiave; }).concat([{ chiave: t.chiave, categoria: nuova }]);
        S.tx.forEach(function (x) { if (x !== t && x.fonte !== 'manuale' && (x.chiave === t.chiave) && ((x.importo > 0) === (t.importo > 0))) { x.cat = nuova; x.fonte = 'regola'; } });
      }
    };
    chiudiSheet();
    if (S.cfg.demo) { applica(); salvaDemo(); render(); toast('Categoria aggiornata'); return; }
    applica(); render();
    post('setCategory', { id: t.id, categoria: nuova, tutti: tutti, chiave: t.chiave })
      .then(function (j) { toast('Salvato' + (j.aggiornati > 1 ? ' (' + j.aggiornati + ' movimenti)' : '')); save(LS_CACHE, { tx: S.tx, regole: S.regole, stato: S.stato }); })
      .catch(function (e) { toast('Errore: ' + e.message); scarica(); });
  }

  /* ---------------------------------------------------------------- IMPORT FILE */
  function leggiFile(f) {
    var nome = f.name.toLowerCase();
    if (/\.xls$/.test(nome)) { toast('Formato .xls vecchio: salvalo come .xlsx o .csv'); return; }
    var p = /\.xlsx$/.test(nome) ? f.arrayBuffer().then(leggiXlsx) : f.text().then(leggiCsv);
    p.then(function (righe) { mostraMappatura(righe, f.name); }).catch(function (e) { toast('File non leggibile: ' + e.message); });
  }
  function leggiCsv(txt) {
    txt = txt.replace(/^﻿/, '');
    var prime = txt.split(/\r?\n/).slice(0, 15).join('\n');
    var sep = [';', ',', '\t', '|'].map(function (s) { return [s, prime.split(s).length]; }).sort(function (a, b) { return b[1] - a[1]; })[0][0];
    var out = [], riga = [], campo = '', q = false;
    for (var i = 0; i < txt.length; i++) {
      var ch = txt[i];
      if (q) { if (ch === '"') { if (txt[i + 1] === '"') { campo += '"'; i++; } else q = false; } else campo += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { riga.push(campo); campo = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; riga.push(campo); out.push(riga); riga = []; campo = ''; }
      else campo += ch;
    }
    if (campo || riga.length) { riga.push(campo); out.push(riga); }
    return out.filter(function (r) { return r.some(function (c) { return String(c).trim(); }); });
  }
  // lettore .xlsx minimale (zip + XML) senza librerie
  function leggiXlsx(buf) {
    var dv = new DataView(buf), u8 = new Uint8Array(buf), eocd = -1;
    for (var i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return Promise.reject(new Error('xlsx non valido'));
    var n = dv.getUint16(eocd + 10, true), off = dv.getUint32(eocd + 16, true), files = {};
    for (var k = 0; k < n; k++) {
      var met = dv.getUint16(off + 10, true), cs = dv.getUint32(off + 20, true), nl = dv.getUint16(off + 28, true), el = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true), lo = dv.getUint32(off + 42, true);
      var nome = new TextDecoder().decode(u8.subarray(off + 46, off + 46 + nl));
      files[nome] = { met: met, cs: cs, lo: lo };
      off += 46 + nl + el + cl;
    }
    function estrai(nome) {
      var f = files[nome]; if (!f) return Promise.resolve(null);
      var s = f.lo + 30 + dv.getUint16(f.lo + 26, true) + dv.getUint16(f.lo + 28, true), dati = u8.subarray(s, s + f.cs);
      if (f.met === 0) return Promise.resolve(new TextDecoder().decode(dati));
      var ds = new Blob([dati]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(ds).text();
    }
    var foglio = Object.keys(files).filter(function (x) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(x); }).sort()[0];
    return Promise.all([estrai('xl/sharedStrings.xml'), estrai(foglio)]).then(function (r) {
      var P = new DOMParser(), ss = [];
      if (r[0]) Array.prototype.forEach.call(P.parseFromString(r[0], 'application/xml').getElementsByTagNameNS('*', 'si'), function (si) {
        ss.push(Array.prototype.map.call(si.getElementsByTagNameNS('*', 't'), function (t) { return t.textContent; }).join(''));
      });
      var doc = P.parseFromString(r[1], 'application/xml'), out = [];
      Array.prototype.forEach.call(doc.getElementsByTagNameNS('*', 'row'), function (row) {
        var riga = [];
        Array.prototype.forEach.call(row.getElementsByTagNameNS('*', 'c'), function (c) {
          var ref = c.getAttribute('r') || '', col = 0, m = ref.match(/^[A-Z]+/);
          if (m) for (var j = 0; j < m[0].length; j++) col = col * 26 + m[0].charCodeAt(j) - 64;
          var t = c.getAttribute('t'), v = c.getElementsByTagNameNS('*', 'v')[0], val = v ? v.textContent : '';
          if (t === 's') val = ss[+val] || '';
          else if (t === 'inlineStr') val = Array.prototype.map.call(c.getElementsByTagNameNS('*', 't'), function (x) { return x.textContent; }).join('');
          riga[(col || riga.length + 1) - 1] = val;
        });
        for (var z = 0; z < riga.length; z++) if (riga[z] == null) riga[z] = '';
        out.push(riga);
      });
      return out.filter(function (r) { return r.some(function (c) { return String(c).trim(); }); });
    });
  }
  function trovaIntestazione(righe) {
    for (var i = 0; i < Math.min(40, righe.length); i++) {
      var r = righe[i].map(function (c) { return String(c).toLowerCase(); }).join('|');
      if (/data/.test(r) && /(importo|entrat|uscit|addebit|accredit|dare|avere|amount)/.test(r)) return i;
    }
    return 0;
  }
  function indovina(h) {
    var L = h.map(function (c) { return String(c).toLowerCase().trim(); });
    var trova = function (re, escl) { for (var i = 0; i < L.length; i++) if (re.test(L[i]) && !(escl && escl.test(L[i]))) return i; return -1; };
    return {
      data: (function () { var a = trova(/data (contabile|operazione|registrazione)|^data$/); return a >= 0 ? a : trova(/data|date/, /valuta/); })(),
      desc: trova(/descrizione|causale|dettagli|operazione|esercente|beneficiario|description/, /data/),
      desc2: (function () { var a = trova(/descrizione|causale|dettagli/), b = -1; for (var i = 0; i < L.length; i++) if (i !== a && /causale|dettagli|descrizione estesa|note|esercente/.test(L[i])) { b = i; break; } return b; })(),
      importo: trova(/^importo|importo \(|amount|^euro$|importo eur/),
      entrate: trova(/entrat|accredit|avere/),
      uscite: trova(/uscit|addebit|dare/),
      ora: trova(/^ora|orario|time/)
    };
  }
  var imp = null;
  function mostraMappatura(righe, nomeFile) {
    var hi = trovaIntestazione(righe), head = righe[hi] || [], dati = righe.slice(hi + 1);
    var g = indovina(head);
    imp = { head: head, dati: dati, nome: nomeFile };
    var opt = function (sel, vuoto) {
      var s = vuoto ? '<option value="-1">— nessuna —</option>' : '';
      head.forEach(function (c, i) { s += '<option value="' + i + '"' + (i === sel ? ' selected' : '') + '>' + esc(c || ('Colonna ' + (i + 1))) + '</option>'; });
      return s;
    };
    var h = '<h3 style="margin:0">Importa «' + esc(nomeFile) + '»</h3><p class="sub">' + dati.length + ' righe trovate. Controlla le colonne:</p>' +
      '<label>Data</label><select id="mData">' + opt(g.data) + '</select>' +
      '<label>Descrizione</label><select id="mDesc">' + opt(g.desc) + '</select>' +
      '<label>Descrizione aggiuntiva (facoltativa)</label><select id="mDesc2">' + opt(g.desc2, true) + '</select>' +
      '<label>Importo (con segno)</label><select id="mImp">' + opt(g.importo, true) + '</select>' +
      '<label>…oppure colonne separate: Entrate</label><select id="mEnt">' + opt(g.importo >= 0 ? -1 : g.entrate, true) + '</select>' +
      '<label>Uscite</label><select id="mUsc">' + opt(g.importo >= 0 ? -1 : g.uscite, true) + '</select>' +
      '<table class="prev"><tr>' + head.slice(0, 5).map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr>' +
      dati.slice(0, 4).map(function (r) { return '<tr>' + r.slice(0, 5).map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>' +
      '<div class="btns"><button class="btn" data-act="do-import" style="flex:1">Importa</button><button class="btn sec" data-act="close">Annulla</button></div>';
    apriSheet(h);
  }
  function numero(v) {
    if (typeof v === 'number') return v;
    var s = String(v || '').replace(/[€\s]|eur/gi, '').replace(/[^\d,.\-+]/g, '');
    if (!s) return NaN;
    var neg = /^-|-$/.test(s); s = s.replace(/[-+]/g, '');
    if (s.indexOf(',') >= 0 && s.indexOf('.') >= 0) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (s.indexOf(',') >= 0) s = s.replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    var n = parseFloat(s); return neg ? -n : n;
  }
  function dataIso(v) {
    var s = String(v || '').trim();
    if (/^\d{4,5}(\.\d+)?$/.test(s) && +s > 20000 && +s < 80000) { var d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 86400000); return d.toISOString().slice(0, 10); }
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
    if (m) { var y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
    return '';
  }
  function eseguiImport() {
    var gi = function (id) { return +$(id).value; };
    var cD = gi('#mData'), cS = gi('#mDesc'), cS2 = gi('#mDesc2'), cI = gi('#mImp'), cE = gi('#mEnt'), cU = gi('#mUsc');
    var visti = {}, righe = [];
    imp.dati.forEach(function (r) {
      var data = dataIso(r[cD]); if (!data) return;
      var importo;
      if (cI >= 0) importo = numero(r[cI]);
      else { var e = cE >= 0 ? numero(r[cE]) : 0, u = cU >= 0 ? numero(r[cU]) : 0; importo = (isNaN(e) ? 0 : Math.abs(e)) - (isNaN(u) ? 0 : Math.abs(u)); }
      if (isNaN(importo) || importo === 0) return;
      var desc = [r[cS], cS2 >= 0 ? r[cS2] : ''].filter(function (x) { return x && String(x).trim(); }).join(' — ');
      var k = data + '|' + importo + '|' + desc; visti[k] = (visti[k] || 0) + 1;
      righe.push({ data: data, importo: Math.round(importo * 100) / 100, descrizione: desc, ora: Cat.estraiOra(desc), n: visti[k] - 1 });
    });
    chiudiSheet();
    if (!righe.length) { toast('Nessuna riga valida: controlla le colonne'); return; }
    if (S.cfg.demo || !S.cfg.url) {
      var ids = {}; S.tx.forEach(function (t) { ids[t.data + '|' + t.importo.toFixed(2)] = (ids[t.data + '|' + t.importo.toFixed(2)] || 0) + 1; });
      var add = 0;
      righe.forEach(function (r, i) {
        var k = r.data + '|' + r.importo.toFixed(2); if (ids[k] > 0) { ids[k]--; return; }
        var c = Cat.classifica({ descrizione: r.descrizione, importo: r.importo, ora: r.ora }, S.regole);
        S.tx.push({ id: 'csv-' + Date.now() + '-' + i, data: r.data, ora: c.ora, importo: r.importo, desc: r.descrizione, esercente: c.esercente, chiave: c.chiave, cat: c.categoria, fonte: c.fonte, canale: c.canale, origine: 'csv', conto: 'CSV' });
        add++;
      });
      if (!S.cfg.demo) { S.cfg.demo = true; save(LS_CFG, S.cfg); }
      salvaDemo(); S.periodo = null; render(); toast(add + ' movimenti aggiunti (solo su questo telefono)');
      return;
    }
    spinner(true);
    var blocchi = [], i;
    for (i = 0; i < righe.length; i += 400) blocchi.push(righe.slice(i, i + 400));
    var tot = 0;
    blocchi.reduce(function (p, b) { return p.then(function () { return post('import', { righe: b, conto: imp.nome }).then(function (j) { tot += j.aggiunti; }); }); }, Promise.resolve())
      .then(function () { toast(tot + ' movimenti importati'); S.periodo = null; return scarica(); })
      .catch(function (e) { toast('Import: ' + e.message); spinner(false); });
  }

  function esportaCsv() {
    var r = [['data', 'ora', 'importo', 'esercente', 'categoria', 'macro', 'canale', 'descrizione']];
    S.tx.slice().sort(function (a, b) { return a.data.localeCompare(b.data); }).forEach(function (t) { r.push([t.data, t.ora, String(t.importo).replace('.', ','), t.esercente, cat(t.cat).nome, macro(t.cat).nome, t.canale, t.desc]); });
    var csv = r.map(function (x) { return x.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = 'gruzzolo.csv'; a.click();
  }

  /* ---------------------------------------------------------------- DEMO */
  function creaDemo() {
    var out = [], seed = 7;
    var rnd = function () { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    var oggi = new Date(), mesi = 5;
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var add = function (d, h, imp, desc, mcc) {
      var data = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      if (d > oggi) return;
      var full = (imp < 0 && h ? 'PAGAMENTO POS ' + Math.abs(imp).toFixed(2).replace('.', ',') + ' EUR DEL ' + pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + ' ORE ' + h + ' PRESSO ' : '') + desc;
      out.push({ data: data, importo: imp, desc: full, mcc: mcc || '' });
    };
    for (var m = mesi - 1; m >= 0; m--) {
      var base = new Date(oggi.getFullYear(), oggi.getMonth() - m, 1);
      var g = function (n) { return new Date(base.getFullYear(), base.getMonth(), n); };
      add(g(10), '', 1180 + Math.round(rnd() * 80), 'BONIFICO DA ACME SRL STIPENDIO ' + MESI[base.getMonth()].toUpperCase());
      add(g(3), '', -13.99, 'NETFLIX.COM');
      add(g(5), '', -10.99, 'SPOTIFY AB');
      add(g(7), '', -22.99, 'OPENAI *CHATGPT SUBSCR');
      add(g(12), '', -8.99, 'PLAYSTATION PLUS');
      add(g(15), '', -7.99, 'DISNEY PLUS');
      add(g(2), '', -9.99, 'ILIAD ITALIA');
      add(g(1), '08:40', -45, 'TRENORD ABBONAMENTO');
      add(g(4), '', -39, 'VIRGIN ACTIVE ITALIA');
      for (var d = 1; d <= 28; d++) {
        var day = g(d), wd = day.getDay();
        if (wd > 0 && wd < 6 && rnd() < .75) add(day, '07:' + (40 + Math.floor(rnd() * 19)), -(1.3 + Math.round(rnd() * 15) / 10), ['BAR CENTRALE SERIATE', 'CAFFETTERIA STAZIONE', 'BAR DEL CORSO'][Math.floor(rnd() * 3)]);
        if (wd > 0 && wd < 6 && rnd() < .45) add(day, '13:' + (10 + Math.floor(rnd() * 40)), -(8 + Math.round(rnd() * 70) / 10), ['SPONTINI MILANO', 'MC DONALD S', 'POKE HOUSE', 'PIADINERIA DA LUCA'][Math.floor(rnd() * 4)]);
        if ((wd === 5 || wd === 6) && rnd() < .55) add(day, '21:' + (10 + Math.floor(rnd() * 40)), -(22 + Math.round(rnd() * 250) / 10), ['PIZZERIA BELLA NAPOLI', 'SUSHI ZEN', 'TRATTORIA LA PERGOLA'][Math.floor(rnd() * 3)]);
        if ((wd === 6) && rnd() < .5) add(day, '23:' + (10 + Math.floor(rnd() * 40)), -(8 + Math.round(rnd() * 120) / 10), 'BIRRERIA IL LUPPOLO');
        if (wd === 2 || wd === 6) add(day, '18:' + (10 + Math.floor(rnd() * 40)), -(25 + Math.round(rnd() * 400) / 10), ['ESSELUNGA SEGRATE', 'LIDL ITALIA', 'CONAD CITY'][Math.floor(rnd() * 3)]);
        if (rnd() < .07) add(day, '', -(15 + Math.round(rnd() * 120) / 10), 'DELIVEROO ITALY');
        if (rnd() < .06) add(day, '', -(10 + Math.round(rnd() * 400) / 10), 'AMZN Mktp IT*' + Math.floor(rnd() * 9999));
        if (rnd() < .04) add(day, '', -(5 + Math.round(rnd() * 500) / 10), 'PAYPAL *STEAM GAMES');
        if (rnd() < .05) add(day, '', -(5 + Math.round(rnd() * 100) / 10), 'GOLDBET SPA');
        if (rnd() < .04) add(day, '', -50, 'PRELIEVO BANCOMAT');
        if (rnd() < .03) add(day, '', -(30 + Math.round(rnd() * 300) / 10), 'ENI STATION');
      }
      add(g(18), '', -(40 + Math.round(rnd() * 30)), 'ZALANDO SE');
      add(g(20), '', -60, 'BONIFICO A FAVORE DI MARCO B. CENA');
    }
    var tx = out.map(function (r, i) {
      var c = Cat.classifica({ descrizione: r.desc, importo: r.importo, mcc: r.mcc }, []);
      return { id: 'demo-' + i, data: r.data, ora: c.ora, importo: Math.round(r.importo * 100) / 100, desc: r.desc, esercente: c.esercente, chiave: c.chiave, cat: c.categoria, fonte: c.fonte, canale: c.canale, origine: 'demo', conto: 'Demo' };
    });
    var d = { tx: tx, regole: [] }; save(LS_DEMO, d); return d;
  }

  /* ---------------------------------------------------------------- EVENTI */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act],[data-tab]'); if (!el) return;
    var a = el.dataset.act;
    if (!a && el.dataset.tab) return vai(el.dataset.tab);
    if (el.tagName === 'A') e.preventDefault();
    switch (a) {
      case 'tab': vai(el.dataset.tab); break;
      case 'periodo': S.periodo = el.dataset.p; render(); break;
      case 'drill': S.filtroMacro = el.dataset.m; S.filtroCat = ''; vai('mov'); break;
      case 'filtra-cat': S.filtroCat = el.dataset.c; S.filtroMacro = ''; vai('mov'); break;
      case 'filtra-chiave': S.cerca = el.dataset.k; S.filtroCat = ''; S.filtroMacro = ''; S.periodo = 'all'; vai('mov'); break;
      case 'fm': S.filtroMacro = el.dataset.m; S.filtroCat = ''; render(); break;
      case 'tx': apriTx(el.dataset.id); break;
      case 'pick': selCat = el.dataset.c; document.querySelectorAll('.catgrid button').forEach(function (b) { b.classList.toggle('on', b.dataset.c === selCat); }); break;
      case 'save-cat': salvaCategoria(); break;
      case 'close': chiudiSheet(); break;
      case 'file': $('#fileIn').click(); break;
      case 'do-import': eseguiImport(); break;
      case 'export': esportaCsv(); break;
      case 'sync': syncBanca(); break;
      case 'connect':
        if (!S.cfg.url || !S.cfg.token) { vai('set'); toast('Inserisci prima URL e token del backend'); break; }
        toast('Preparo il collegamento…'); spinner(true);
        api('action=connect&format=json').then(function (j) {
          spinner(false);
          location.href = j.url; // nell'APK si apre nel browser del telefono
        }).catch(function (er) { spinner(false); toast('Collegamento: ' + er.message); });
        break;
      case 'save-cfg':
        S.cfg.url = $('#cfgUrl').value.trim(); S.cfg.token = $('#cfgTok').value.trim(); S.cfg.demo = false; save(LS_CFG, S.cfg);
        S.tx = []; S.stato = null; S.periodo = null; scarica(); break;
      case 'demo-on': S.cfg.demo = true; save(LS_CFG, S.cfg); localStorage.removeItem(LS_DEMO); S.periodo = null; avvia(); vai('home'); break;
      case 'demo-off': S.cfg.demo = false; save(LS_CFG, S.cfg); S.tx = []; S.regole = []; S.stato = null; S.periodo = null; avvia(); break;
      case 'del-rule':
        var k = el.dataset.k; S.regole = S.regole.filter(function (r) { return r.chiave !== k; });
        if (S.cfg.demo) { salvaDemo(); render(); } else post('deleteRule', { chiave: k }).then(function () { render(); toast('Regola eliminata'); }).catch(function (er) { toast(er.message); });
        break;
      case 'recat':
        if (S.cfg.demo) {
          S.tx.forEach(function (t) { if (t.fonte === 'manuale') return; var c = Cat.classifica({ descrizione: t.desc, importo: t.importo, ora: t.ora }, S.regole); t.cat = c.categoria; t.fonte = c.fonte; t.canale = c.canale; });
          salvaDemo(); render(); toast('Fatto');
        } else { spinner(true); post('recategorize').then(function (j) { toast(j.aggiornati + ' movimenti cambiati'); return scarica(); }).catch(function (er) { toast(er.message); spinner(false); }); }
        break;
    }
  });
  document.addEventListener('input', function (e) {
    if (e.target.id === 'cerca') {
      S.cerca = e.target.value; var pos = e.target.selectionStart; render();
      var i = $('#cerca'); if (i) { i.focus(); i.setSelectionRange(pos, pos); }
    }
  });
  $('#fileIn').addEventListener('change', function (e) { var f = e.target.files[0]; if (f) leggiFile(f); e.target.value = ''; });
  $('#sheetBg').addEventListener('click', chiudiSheet);
  $('#btnSync').addEventListener('click', function () { if (S.cfg.demo) { toast('Modalità demo'); return; } if (S.cfg.url) syncBanca(); else vai('set'); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && S.cfg.url && !S.cfg.demo && !S.caricamento) scarica(); });

  if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.Capacitor) { try { navigator.serviceWorker.register('sw.js'); } catch (e) { } }
  avvia();
})();
