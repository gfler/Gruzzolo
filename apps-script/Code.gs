/* ==========================================================================
   GRUZZOLO — Backend Google Apps Script
   - Collega isybank via Enable Banking (PSD2, sola lettura)
   - Scarica i movimenti ogni 4 ore e li salva nel Google Sheet
   - Categorizza in automatico (Categorie.gs) + AI Groq opzionale
   - Riceve CSV/Excel di supporto dall'app e le tue correzioni
   Proprietà dello script richieste (Impostazioni progetto > Proprietà script):
     EB_APP_ID        id applicazione Enable Banking
     EB_PRIVATE_KEY   contenuto del file .pem della chiave privata
     REDIRECT_URL     URL della web app (…/exec), uguale a quello registrato su Enable Banking
   Opzionali:
     EB_ASPSP_NAME    nome banca su Enable Banking (default "Isybank")
     GROQ_API_KEY     per categorizzare con l'AI gli esercenti sconosciuti
     GROQ_MODEL       modello Groq (default llama-3.3-70b-versatile)
   ========================================================================== */

var PROP = PropertiesService.getScriptProperties();
var EB_API = 'https://api.enablebanking.com';
var SH_TX = 'Movimenti', SH_RULES = 'Regole', SH_AI = 'Esercenti AI', SH_LOG = 'Log';
var HEAD = ['id', 'data', 'ora', 'importo', 'descrizione', 'esercente', 'chiave', 'mcc', 'categoria', 'fonte', 'canale', 'origine', 'conto', 'inserito'];
var COL = {}; HEAD.forEach(function (h, i) { COL[h] = i; });

/* ----------------------------------------------------------- SETUP (una volta) */
function setup() {
  ensureSheets_();
  if (!PROP.getProperty('API_TOKEN')) PROP.setProperty('API_TOKEN', Utilities.getUuid().replace(/-/g, ''));
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncBanca') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncBanca').timeBased().everyHours(6).create();
  Logger.log('✅ Setup completato.');
  Logger.log('🔑 TOKEN per l\'app: ' + PROP.getProperty('API_TOKEN'));
  Logger.log('🔗 URL web app (dopo il deploy): ' + (PROP.getProperty('REDIRECT_URL') || ScriptApp.getService().getUrl()));
}

/** Prova la chiave e mostra il nome esatto di isybank su Enable Banking */
function testCollegamento() {
  var a = ebFetch_('get', '/aspsps?country=IT&psu_type=personal');
  var nomi = (a.aspsps || []).map(function (x) { return x.name; });
  var isy = nomi.filter(function (n) { return /isy|intesa/i.test(n); });
  Logger.log('Chiave OK. Banche italiane disponibili: ' + nomi.length);
  Logger.log('Corrispondenze isybank/Intesa: ' + JSON.stringify(isy));
}

/* ----------------------------------------------------------- WEB APP */
function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    // ritorno dalla banca dopo l'autorizzazione
    if (p.code) return completaAuth_(p);
    if (p.error) {
      log_('ritorno dalla banca con errore', p.error + ' / ' + (p.error_description || ''));
      PROP.setProperty('ULTIMO_ERRORE', 'Autorizzazione annullata: ' + (p.error_description || p.error) + '. Riprova e completa TUTTE le conferme isybank senza chiudere la pagina.');
      return testo_('❌ Autorizzazione non completata: ' + (p.error_description || p.error) +
        '\n\nRiprova: genera un link NUOVO, conferma con l\'impronta e poi lascia la pagina aperta finché arriva "isybank collegata".');
    }
    if (!auth_(p.token)) return json_({ ok: false, error: 'Token non valido' });
    switch (p.action) {
      case 'connect':
        var url = avviaAuth_();
        if (p.format === 'json') return json_({ ok: true, url: url });
        return testo_('Per collegare isybank copia questo link e aprilo nel browser:\n\n' + url + '\n\n(Conferma con l\'app isybank e attendi la pagina "isybank collegata".)');
      case 'sync':
        return json_({ ok: true, nuovi: syncBanca(), stato: stato_() });
      default:
        return json_(dati_());
    }
  } catch (err) {
    log_('doGet', err);
    if (p.code || (p.action === 'connect' && p.format !== 'json')) return testo_('❌ Errore: ' + String(err.message || err));
    return json_({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, error: 'JSON non valido' }); }
  if (!auth_(body.token)) return json_({ ok: false, error: 'Token non valido' });
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    switch (body.action) {
      case 'import': return json_(importa_(body.righe || [], body.conto || 'CSV'));
      case 'setCategory': return json_(impostaCategoria_(body.id, body.categoria, body.tutti, body.chiave));
      case 'deleteRule': return json_(eliminaRegola_(body.chiave));
      case 'recategorize': return json_({ ok: true, aggiornati: ricategorizza_() });
      case 'deleteTx': return json_(eliminaMovimento_(body.id));
      case 'setPrefs': PROP.setProperty('PREFS', JSON.stringify(body.prefs || {}).slice(0, 8500)); return json_({ ok: true });
      default: return json_({ ok: false, error: 'azione sconosciuta' });
    }
  } catch (err) {
    log_('doPost ' + body.action, err);
    return json_({ ok: false, error: String(err.message || err) });
  } finally { lock.releaseLock(); }
}

/* ----------------------------------------------------------- ENABLE BANKING */
function jwt_() {
  var appId = PROP.getProperty('EB_APP_ID');
  var key = PROP.getProperty('EB_PRIVATE_KEY');
  if (!appId || !key) throw new Error('Mancano EB_APP_ID o EB_PRIVATE_KEY nelle proprietà dello script.');
  var now = Math.floor(Date.now() / 1000);
  var h = b64url_(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: appId }));
  var p = b64url_(JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + 3600 }));
  var sig = Utilities.computeRsaSha256Signature(h + '.' + p, pem_(key));
  return h + '.' + p + '.' + Utilities.base64EncodeWebSafe(sig).replace(/=+$/, '');
}

function b64url_(str) {
  return Utilities.base64EncodeWebSafe(Utilities.newBlob(str).getBytes()).replace(/=+$/, '');
}

// Ricostruisce il PEM anche se incollato su una riga sola
function pem_(k) {
  k = String(k).replace(/\\n/g, '\n');
  if (/BEGIN RSA PRIVATE KEY/.test(k)) {
    throw new Error('La chiave è in formato PKCS#1. Convertila con: openssl pkcs8 -topk8 -nocrypt -in chiave.pem -out chiave-pkcs8.pem (vedi GUIDA).');
  }
  var body = k.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  var lines = body.match(/.{1,64}/g) || [];
  return '-----BEGIN PRIVATE KEY-----\n' + lines.join('\n') + '\n-----END PRIVATE KEY-----\n';
}

function ebFetch_(method, path, payload) {
  var opt = {
    method: method, muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + jwt_() }
  };
  if (payload) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
  var r = UrlFetchApp.fetch(EB_API + path, opt);
  var code = r.getResponseCode(), txt = r.getContentText();
  if (code >= 300) {
    var err = new Error('Enable Banking ' + code + ': ' + txt.slice(0, 400));
    err.status = code;
    throw err;
  }
  return txt ? JSON.parse(txt) : {};
}

function avviaAuth_() {
  var nome = PROP.getProperty('EB_ASPSP_NAME') || 'Isybank';
  var redirect = PROP.getProperty('REDIRECT_URL') || ScriptApp.getService().getUrl();
  var secondi = 89 * 86400;
  try {
    var a = ebFetch_('get', '/aspsps?country=IT&psu_type=personal');
    var b = (a.aspsps || []).filter(function (x) { return x.name.toLowerCase() === nome.toLowerCase(); })[0];
    if (!b) throw new Error('Banca "' + nome + '" non trovata su Enable Banking. Esegui testCollegamento() per vedere il nome esatto e mettilo in EB_ASPSP_NAME.');
    if (b.maximum_consent_validity) secondi = Math.min(b.maximum_consent_validity - 3600, 179 * 86400);
  } catch (e) { if (/non trovata/.test(e.message)) throw e; }
  var state = Utilities.getUuid();
  PROP.setProperty('AUTH_STATE', state);
  var r = ebFetch_('post', '/auth', {
    access: {
      valid_until: new Date(Date.now() + secondi * 1000).toISOString(),
      balances: true,
      transactions: true,
      // niente storico oltre 90 giorni: evita la SECONDA conferma (SCA extra) che isybank chiede
      transactions_extended_history: false
    },
    aspsp: { name: nome, country: 'IT' },
    state: state,
    redirect_url: redirect,
    psu_type: 'personal',
    language: 'it'
  });
  return r.url;
}

function completaAuth_(p) {
  log_('ritorno dalla banca', 'code ricevuto, state ' + (p.state === PROP.getProperty('AUTH_STATE') ? 'ok' : 'NON valido'));
  if (!p.state || p.state !== PROP.getProperty('AUTH_STATE')) {
    return testo_('⚠️ Link scaduto: riapri "Collega isybank" dall\'app e riprova (usa solo l\'ultimo link generato).');
  }
  var s = ebFetch_('post', '/sessions', { code: p.code });
  var conti = (s.accounts || []).filter(function (a) { return a && a.uid; }).map(function (a) {
    return { uid: a.uid, nome: a.name || a.product || a.cash_account_type || 'Conto', iban: (a.account_id && a.account_id.iban) || '', valuta: a.currency || 'EUR' };
  });
  PROP.setProperty('SESSION_ID', s.session_id || '');
  PROP.setProperty('ACCOUNTS', JSON.stringify(conti));
  PROP.setProperty('VALID_UNTIL', (s.access && s.access.valid_until) || '');
  PROP.setProperty('STATO', 'collegato');
  PROP.deleteProperty('AUTH_STATE');
  PROP.deleteProperty('LAST_SYNC');
  var n = 0, extra = '';
  try { n = syncBanca(); } catch (e) { extra = '\n\n⚠️ Primo download non riuscito: ' + e.message; }
  conti = JSON.parse(PROP.getProperty('ACCOUNTS') || '[]');
  if (!conti.length) extra += '\n\n⚠️ La banca non ha restituito nessun conto.';
  return testo_('✅ isybank collegata!\n\nConti: ' + conti.map(function (c) { return c.nome; }).join(', ') +
    '\nMovimenti importati: ' + n + extra + '\n\nPuoi chiudere questa pagina e tornare su Gruzzolo.');
}

/* ----------------------------------------------------------- SYNC */
/* La banca (PSD2) consente solo 4 accessi al giorno senza che tu sia presente.
   I giri automatici ne usano al massimo 3, così ne resta 1 per l'aggiornamento manuale. */
function accessiOggi_() {
  var lim = Date.now() - 24 * 3600 * 1000, l = [];
  try { l = JSON.parse(PROP.getProperty('ACCESSI') || '[]'); } catch (x) { }
  return l.filter(function (t) { return t > lim; });
}
function segnaAccesso_() { var l = accessiOggi_(); l.push(Date.now()); PROP.setProperty('ACCESSI', JSON.stringify(l)); }
var MSG_LIMITE = 'Limite giornaliero della banca raggiunto (4 aggiornamenti ogni 24 ore): i dati si aggiornano da soli più tardi. Non è un errore.';

function syncBanca(ev) {
  var auto = !!(ev && ev.triggerUid !== undefined), usati = accessiOggi_().length;
  if (usati >= (auto ? 3 : 4)) { if (!auto) PROP.setProperty('ULTIMO_ERRORE', MSG_LIMITE); return 0; }
  var conti = JSON.parse(PROP.getProperty('ACCOUNTS') || '[]');
  if (!conti.length && PROP.getProperty('SESSION_ID')) conti = recuperaConti_();
  if (!conti.length) {
    PROP.setProperty('ULTIMO_ERRORE', PROP.getProperty('SESSION_ID')
      ? 'La sessione con la banca non contiene conti: rifai "Collega isybank" e, sulla pagina della banca, seleziona il conto.'
      : 'La banca non è mai tornata allo script dopo l\'autorizzazione (nessuna sessione). Rifai "Collega isybank" dall\'app e arriva fino alla pagina verde "isybank collegata".');
    return 0;
  }
  var ultimo = PROP.getProperty('LAST_SYNC');
  // Molte banche italiane danno al massimo 90 giorni di storico: si prova dal più lungo al più corto
  var tentativi = ultimo ? [giorni_(new Date(ultimo), -10)] : [giorni_(new Date(), -89), giorni_(new Date(), -30)];
  var nuovi = [], errori = [], limite = false;
  conti.forEach(function (c) {
    for (var i = 0; i < tentativi.length; i++) {
      try {
        segnaAccesso_();
        nuovi = nuovi.concat(scaricaConto_(c, tentativi[i]));
        return;
      } catch (e) {
        if (e.status === 429 || /RATE_LIMIT|multiplicity/i.test(e.message)) { limite = true; break; }
        errori.push(c.nome + ' (dal ' + tentativi[i] + '): ' + e.message);
        log_('syncBanca ' + c.nome + ' dal ' + tentativi[i], e);
        if (e.status === 401 || /expired|revoked|invalid session|session.*not.*(found|valid)/i.test(e.message)) {
          PROP.setProperty('STATO', 'scaduto');
          break;
        }
      }
    }
  });
  var n = aggiungi_(nuovi, 'banca');
  if (limite && !errori.length) { PROP.setProperty('ULTIMO_ERRORE', MSG_LIMITE); return n; }
  if (nuovi.length || !errori.length) {
    PROP.setProperty('LAST_SYNC', new Date().toISOString());
    if (PROP.getProperty('STATO') !== 'scaduto') PROP.setProperty('STATO', 'collegato');
    PROP.deleteProperty('ULTIMO_ERRORE');
  }
  if (errori.length) PROP.setProperty('ULTIMO_ERRORE', errori.join(' | ').slice(0, 900));
  if (errori.length && !nuovi.length) throw new Error(errori[errori.length - 1]);
  return n;
}

// Se la sessione esiste ma i conti non sono stati salvati, li richiede a Enable Banking
function recuperaConti_() {
  var s = ebFetch_('get', '/sessions/' + PROP.getProperty('SESSION_ID'));
  var lista = s.accounts_data || s.accounts || [];
  var conti = lista.map(function (a) {
    if (typeof a === 'string') return { uid: a, nome: 'Conto', iban: '', valuta: 'EUR' };
    return { uid: a.uid, nome: a.name || a.product || 'Conto', iban: (a.account_id && a.account_id.iban) || a.identification_hash || '', valuta: a.currency || 'EUR' };
  }).filter(function (c) { return c.uid; });
  if (conti.length) {
    PROP.setProperty('ACCOUNTS', JSON.stringify(conti));
    if (s.access && s.access.valid_until) PROP.setProperty('VALID_UNTIL', s.access.valid_until);
  }
  log_('recuperaConti', 'sessione ' + (s.status || '') + ', conti trovati: ' + conti.length);
  return conti;
}

function scaricaConto_(c, da) {
  var out = [], ck = null, giri = 0;
  do {
    var q = '?date_from=' + da + (ck ? '&continuation_key=' + encodeURIComponent(ck) : '');
    var r = ebFetch_('get', '/accounts/' + c.uid + '/transactions' + q);
    (r.transactions || []).forEach(function (t) {
      if (t.status && t.status !== 'BOOK') return;   // i movimenti in attesa arrivano quando contabilizzati
      out.push(daEB_(t, c));
    });
    ck = r.continuation_key; giri++;
  } while (ck && giri < 60);
  return out;
}

/** Esegui dall'editor se qualcosa non va: scrive nel log tutto lo stato */
function diagnosi() {
  ['STATO', 'VALID_UNTIL', 'LAST_SYNC', 'SESSION_ID', 'ACCOUNTS', 'ULTIMO_ERRORE', 'REDIRECT_URL', 'EB_APP_ID'].forEach(function (k) {
    Logger.log(k + ' = ' + PROP.getProperty(k));
  });
  Logger.log('Movimenti nel foglio: ' + Math.max(0, foglio_(SH_TX).getLastRow() - 1));
  try { Logger.log('Sync: ' + syncBanca() + ' nuovi movimenti'); } catch (e) { Logger.log('ERRORE sync: ' + e.message); }
}

function daEB_(t, conto) {
  var dbit = t.credit_debit_indicator === 'DBIT';
  var imp = Math.abs(parseFloat((t.transaction_amount && t.transaction_amount.amount) || '0')) * (dbit ? -1 : 1);
  var parte = dbit ? (t.creditor && t.creditor.name) : (t.debtor && t.debtor.name);
  var rem = (t.remittance_information || []).join(' ').trim();
  var desc = [parte, rem].filter(function (x) { return x; }).join(' — ') || t.note || '(senza descrizione)';
  // data reale dell'acquisto: la banca spesso "contabilizza" 1-3 giorni dopo
  var data = dataReale_(desc, t.transaction_date, t.booking_date, t.value_date);
  var id = t.entry_reference || t.transaction_id || ('eb-' + hash_([data, imp.toFixed(2), desc].join('|')));
  return { id: String(id), data: data, ora: '', importo: Math.round(imp * 100) / 100, descrizione: desc, controparte: parte || '', mcc: t.merchant_category_code || '', conto: conto.nome };
}

/* Data vera di un movimento: 1) data scritta nella descrizione ("DEL 28.11", "IL 28/11/2026"),
   2) transaction_date, 3) value_date, 4) booking_date. */
function dataReale_(desc, trans, book, valuta) {
  var rif = String(book || valuta || trans || '').slice(0, 10), m = String(desc || '').match(/\b(?:DEL|IL|DATA)\s+(\d{1,2})[.\/-](\d{1,2})(?:[.\/-](\d{2,4}))?/i);
  if (m && /^\d{4}-\d{2}-\d{2}$/.test(rif)) {
    var g = +m[1], mo = +m[2], y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : +rif.slice(0, 4);
    if (g >= 1 && g <= 31 && mo >= 1 && mo <= 12) {
      var d = new Date(Date.UTC(y, mo - 1, g)), r = new Date(rif + 'T00:00:00Z');
      if (!m[3] && d - r > 4 * 86400000) d = new Date(Date.UTC(y - 1, mo - 1, g)); // es. acquisto di dicembre contabilizzato a gennaio
      if (Math.abs(d - r) <= 12 * 86400000) return Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd');
    }
  }
  return String(trans || valuta || book || '').slice(0, 10);
}

/* Esegui UNA volta dall'editor: corregge le date dei movimenti già scaricati. */
function correggiDate() {
  var sh = foglio_(SH_TX), v = righe_(sh), cambiate = 0;
  var col = v.map(function (r) {
    var vecchia = dataStr_(r[COL.data]), nuova = r[COL.origine] === 'banca' ? dataReale_(r[COL.descrizione], '', vecchia, '') : vecchia;
    if (nuova !== vecchia) cambiate++;
    return [nuova];
  });
  if (col.length) sh.getRange(2, COL.data + 1, col.length, 1).setValues(col);
  Logger.log('Date corrette: ' + cambiate + ' su ' + v.length);
  return cambiate;
}

/* Aggiunge movimenti evitando doppioni (stesso id, oppure stessa data+importo
   già presente da un'altra origine: es. CSV caricato e poi arrivato dalla banca) */
function aggiungi_(lista, origine) {
  if (!lista.length) return 0;
  var sh = foglio_(SH_TX);
  var esistenti = righe_(sh);
  var ids = {}, altri = {};
  esistenti.forEach(function (r) {
    ids[String(r[COL.id])] = 1;
    if (r[COL.origine] !== origine) {
      var k = dataStr_(r[COL.data]) + '|' + Number(r[COL.importo]).toFixed(2);
      altri[k] = (altri[k] || 0) + 1;
    }
  });
  var regole = regole_(), cacheAi = cacheAi_();
  var out = [], adesso = new Date();
  lista.forEach(function (t) {
    if (!t.data || isNaN(t.importo)) return;
    if (ids[t.id]) return;
    var k = t.data + '|' + Number(t.importo).toFixed(2);
    if (altri[k] > 0) { altri[k]--; return; }
    ids[t.id] = 1;
    var c = Cat.classifica({ descrizione: t.descrizione, controparte: t.controparte, importo: t.importo, mcc: t.mcc, ora: t.ora }, regole);
    if (c.categoria === 'da_classificare' && cacheAi[c.chiave]) { c.categoria = cacheAi[c.chiave]; c.fonte = 'ai'; }
    out.push([t.id, t.data, c.ora || t.ora || '', t.importo, t.descrizione, c.esercente, c.chiave, t.mcc || '', c.categoria, c.fonte, c.canale, origine, t.conto || '', adesso]);
  });
  if (!out.length) return 0;
  aiSuRighe_(out, cacheAi);
  sh.getRange(sh.getLastRow() + 1, 1, out.length, HEAD.length).setValues(out);
  return out.length;
}

/* ----------------------------------------------------------- AI (opzionale) */
function aiSuRighe_(righe, cache) {
  var key = PROP.getProperty('GROQ_API_KEY');
  if (!key) return;
  var daFare = {}, n = 0;
  righe.forEach(function (r) {
    if (r[COL.categoria] === 'da_classificare' && r[COL.chiave] && !daFare[r[COL.chiave]] && n < 40) {
      daFare[r[COL.chiave]] = { esempio: r[COL.descrizione], importo: r[COL.importo], mcc: r[COL.mcc] }; n++;
    }
  });
  if (!n) return;
  var res = {};
  try { res = groq_(daFare, key); } catch (e) { log_('groq', e); return; }
  var shAi = foglio_(SH_AI), nuove = [];
  Object.keys(res).forEach(function (k) { if (!cache[k]) { cache[k] = res[k]; nuove.push([k, res[k], new Date()]); } });
  if (nuove.length) shAi.getRange(shAi.getLastRow() + 1, 1, nuove.length, 3).setValues(nuove);
  righe.forEach(function (r) {
    var c = res[r[COL.chiave]];
    if (r[COL.categoria] === 'da_classificare' && c) {
      r[COL.categoria] = Cat.affinaPasto(c, r[COL.ora], r[COL.importo]);
      r[COL.fonte] = 'ai';
      r[COL.canale] = Cat.canale(Cat.pulisci(r[COL.descrizione]), r[COL.categoria], r[COL.mcc]);
    }
  });
}

function groq_(items, key) {
  var valide = Cat.CATEGORIE.filter(function (c) { return c.tipo !== 'income' && c.id !== 'da_classificare'; });
  var elenco = valide.map(function (c) { return '- ' + c.id + ': ' + c.nome + (c.hint ? ' (' + c.hint + ')' : ''); }).join('\n');
  var input = Object.keys(items).map(function (k) {
    var it = items[k];
    return { chiave: k, descrizione_banca: String(it.esempio).slice(0, 160), importo: it.importo, mcc: it.mcc || null };
  });
  var r = UrlFetchApp.fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + key },
    payload: JSON.stringify({
      model: PROP.getProperty('GROQ_MODEL') || 'llama-3.3-70b-versatile',
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'Sei un classificatore di spese bancarie italiane. Per ogni esercente scegli UNA categoria tra quelle elencate, usando solo gli id. Se non sei ragionevolmente sicuro usa "da_classificare". Rispondi solo con JSON: {"risultati": {"<chiave>": "<id_categoria>"}}.\nCategorie:\n' + elenco },
        { role: 'user', content: JSON.stringify(input) }
      ]
    })
  });
  if (r.getResponseCode() >= 300) throw new Error('Groq ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
  var txt = JSON.parse(r.getContentText()).choices[0].message.content;
  var obj = (JSON.parse(txt).risultati) || {};
  var out = {};
  Object.keys(obj).forEach(function (k) { if (Cat.BY_ID[obj[k]] && obj[k] !== 'da_classificare' && items[k]) out[k] = obj[k]; });
  return out;
}

/* ----------------------------------------------------------- IMPORT CSV (supporto) */
function importa_(righe, conto) {
  var lista = righe.map(function (r) {
    var imp = Number(r.importo);
    return {
      id: 'csv-' + hash_([r.data, imp.toFixed(2), String(r.descrizione).toLowerCase().replace(/\s+/g, ' ').trim(), r.n || 0].join('|')),
      data: r.data, ora: r.ora || '', importo: Math.round(imp * 100) / 100, descrizione: String(r.descrizione || '').slice(0, 500),
      controparte: '', mcc: '', conto: conto
    };
  });
  var n = aggiungi_(lista, 'csv');
  return { ok: true, aggiunti: n, saltati: lista.length - n };
}

/* ----------------------------------------------------------- CORREZIONI */
function impostaCategoria_(id, categoria, tutti, chiave) {
  if (!Cat.BY_ID[categoria]) return { ok: false, error: 'categoria sconosciuta' };
  var sh = foglio_(SH_TX), dati = righe_(sh), aggiornati = 0;
  var riga = -1;
  for (var i = 0; i < dati.length; i++) if (String(dati[i][COL.id]) === String(id)) { riga = i; break; }
  if (riga < 0) return { ok: false, error: 'movimento non trovato' };
  chiave = String(chiave || dati[riga][COL.chiave] || '').toLowerCase().trim();
  dati[riga][COL.categoria] = categoria; dati[riga][COL.fonte] = 'manuale';
  aggiornati = 1;
  if (tutti && chiave) {
    salvaRegola_(chiave, categoria);
    var entrataCat = Cat.BY_ID[categoria].tipo === 'income';
    dati.forEach(function (r, j) {
      if (j === riga || r[COL.fonte] === 'manuale') return;
      if ((Number(r[COL.importo]) > 0) !== entrataCat && Cat.BY_ID[categoria].tipo !== 'excl') return;
      if (String(r[COL.chiave]) === chiave || Cat.pulisci(r[COL.descrizione]).indexOf(chiave) >= 0) {
        r[COL.categoria] = categoria; r[COL.fonte] = 'regola'; aggiornati++;
      }
    });
  }
  scriviColonne_(sh, dati, ['categoria', 'fonte']);
  return { ok: true, aggiornati: aggiornati };
}

function ricategorizza_() {
  var sh = foglio_(SH_TX), dati = righe_(sh), regole = regole_(), cache = cacheAi_(), n = 0;
  dati.forEach(function (r) {
    if (r[COL.fonte] === 'manuale') return;
    var c = Cat.classifica({ descrizione: r[COL.descrizione], importo: Number(r[COL.importo]), mcc: r[COL.mcc], ora: r[COL.ora] }, regole);
    if (c.categoria === 'da_classificare' && cache[c.chiave]) { c.categoria = Cat.affinaPasto(cache[c.chiave], c.ora, Number(r[COL.importo])); c.fonte = 'ai'; }
    if (r[COL.categoria] !== c.categoria) n++;
    r[COL.categoria] = c.categoria; r[COL.fonte] = c.fonte; r[COL.canale] = c.canale; r[COL.esercente] = c.esercente; r[COL.chiave] = c.chiave;
  });
  aiSuRighe_(dati, cache);
  scriviColonne_(sh, dati, ['esercente', 'chiave', 'categoria', 'fonte', 'canale']);
  return n;
}

function eliminaMovimento_(id) {
  var sh = foglio_(SH_TX), dati = righe_(sh);
  for (var i = 0; i < dati.length; i++) if (String(dati[i][COL.id]) === String(id)) { sh.deleteRow(i + 2); return { ok: true }; }
  return { ok: false, error: 'non trovato' };
}

function salvaRegola_(chiave, categoria) {
  var sh = foglio_(SH_RULES), v = sh.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) if (String(v[i][0]).toLowerCase() === chiave) { sh.getRange(i + 1, 2).setValue(categoria); return; }
  sh.appendRow([chiave, categoria, new Date()]);
}

function eliminaRegola_(chiave) {
  var sh = foglio_(SH_RULES), v = sh.getDataRange().getValues();
  for (var i = v.length - 1; i >= 1; i--) if (String(v[i][0]).toLowerCase() === String(chiave).toLowerCase()) sh.deleteRow(i + 1);
  return { ok: true };
}

/* ----------------------------------------------------------- DATI PER L'APP */
function dati_() {
  var dati = righe_(foglio_(SH_TX)).map(function (r) {
    return [String(r[COL.id]), dataStr_(r[COL.data]), oraStr_(r[COL.ora]), Number(r[COL.importo]), String(r[COL.descrizione]), String(r[COL.esercente]), String(r[COL.chiave]), String(r[COL.categoria]), String(r[COL.fonte]), String(r[COL.canale]), String(r[COL.origine]), String(r[COL.conto])];
  });
  var prefs = {}; try { prefs = JSON.parse(PROP.getProperty('PREFS') || '{}'); } catch (x) { }
  return { ok: true, movimenti: dati, regole: regole_(), stato: stato_(), prefs: prefs };
}

function stato_() {
  return {
    stato: PROP.getProperty('STATO') || 'non collegato',
    scadenza: PROP.getProperty('VALID_UNTIL') || '',
    ultimoSync: PROP.getProperty('LAST_SYNC') || '',
    conti: JSON.parse(PROP.getProperty('ACCOUNTS') || '[]').map(function (c) { return c.nome; }),
    ai: !!PROP.getProperty('GROQ_API_KEY'),
    errore: PROP.getProperty('ULTIMO_ERRORE') || ''
  };
}

/* ----------------------------------------------------------- UTILITÀ */
function ensureSheets_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  [[SH_TX, HEAD], [SH_RULES, ['chiave', 'categoria', 'creata']], [SH_AI, ['chiave', 'categoria', 'creata']], [SH_LOG, ['quando', 'dove', 'errore']]].forEach(function (d) {
    var sh = ss.getSheetByName(d[0]) || ss.insertSheet(d[0]);
    if (sh.getLastRow() === 0) { sh.appendRow(d[1]); sh.setFrozenRows(1); sh.getRange(1, 1, 1, d[1].length).setFontWeight('bold'); }
  });
  var tx = ss.getSheetByName(SH_TX);
  tx.getRange('B:B').setNumberFormat('@'); tx.getRange('C:C').setNumberFormat('@'); tx.getRange('A:A').setNumberFormat('@');
}
function foglio_(n) { var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(n); if (!sh) { ensureSheets_(); sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(n); } return sh; }
function righe_(sh) { var n = sh.getLastRow(); return n < 2 ? [] : sh.getRange(2, 1, n - 1, HEAD.length).getValues(); }
function scriviColonne_(sh, dati, nomi) {
  if (!dati.length) return;
  nomi.forEach(function (nome) {
    var c = COL[nome];
    sh.getRange(2, c + 1, dati.length, 1).setValues(dati.map(function (r) { return [r[c]]; }));
  });
}
function regole_() {
  var v = foglio_(SH_RULES).getDataRange().getValues(); var out = [];
  for (var i = 1; i < v.length; i++) if (v[i][0]) out.push({ chiave: String(v[i][0]).toLowerCase(), categoria: String(v[i][1]) });
  return out;
}
function cacheAi_() {
  var v = foglio_(SH_AI).getDataRange().getValues(); var out = {};
  for (var i = 1; i < v.length; i++) if (v[i][0]) out[String(v[i][0])] = String(v[i][1]);
  return out;
}
function auth_(t) { var k = PROP.getProperty('API_TOKEN'); return k && t && String(t) === k; }
function testo_(t) { return ContentService.createTextOutput(t).setMimeType(ContentService.MimeType.TEXT); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function html_(titolo, corpo) {
  return HtmlService.createHtmlOutput(
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<div style="font-family:system-ui;background:#0b1020;color:#e8ecf8;min-height:100vh;padding:28px">' +
    '<h2 style="margin-top:0">' + titolo + '</h2><div style="line-height:1.5;color:#b8c0d8">' + corpo + '</div></div>' +
    '<style>.btn{display:inline-block;background:#10b981;color:#04130d;padding:14px 20px;border-radius:12px;font-weight:700;text-decoration:none}</style>'
  ).setTitle('Gruzzolo').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
function hash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('').slice(0, 20);
}
function giorni_(d, delta) { var x = new Date(d.getTime() + delta * 86400000); return Utilities.formatDate(x, 'UTC', 'yyyy-MM-dd'); }
function dataStr_(v) { return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(v).slice(0, 10); }
function oraStr_(v) { return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'HH:mm') : String(v || ''); }
function log_(dove, err) {
  try { foglio_(SH_LOG).appendRow([new Date(), dove, String(err && err.message || err).slice(0, 500)]); } catch (x) { }
}
