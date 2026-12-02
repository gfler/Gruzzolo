/* ==========================================================================
   GRUZZOLO — Motore di categorizzazione automatica
   File condiviso: lo stesso codice gira nell'app (categorie.js) e in
   Google Apps Script (Categorie.gs). Non usa librerie esterne.
   Ordine di decisione:
     1. regole tue (imparate quando correggi una categoria)
     2. dizionario esercenti italiani (parole chiave)
     3. codice MCC fornito dalla banca (tipo di esercente)
     4. (solo backend, opzionale) AI Groq per gli esercenti sconosciuti
     5. ripiego: bonifici / entrate / "da classificare"
   In più: pranzo/cena/colazione dall'orario, canale online vs negozio.
   ========================================================================== */
var Cat = (function () {
  'use strict';

  // ---------------------------------------------------------------- MACRO
  var MACRO = [
    { id: 'cibo',            nome: 'Cibo',             emoji: '🍽️', colore: '#f59e0b' },
    { id: 'trasporti',       nome: 'Trasporti',        emoji: '🚆', colore: '#3b82f6' },
    { id: 'abbonamenti',     nome: 'Abbonamenti',      emoji: '🔁', colore: '#a855f7' },
    { id: 'online',          nome: 'Acquisti online',  emoji: '🛒', colore: '#ec4899' },
    { id: 'shopping',        nome: 'Negozi',           emoji: '🛍️', colore: '#f472b6' },
    { id: 'casa',            nome: 'Casa & bollette',  emoji: '🏠', colore: '#14b8a6' },
    { id: 'salute',          nome: 'Salute & cura',    emoji: '💊', colore: '#22c55e' },
    { id: 'svago',           nome: 'Svago & uscite',   emoji: '🎉', colore: '#f97316' },
    { id: 'viaggi',          nome: 'Viaggi',           emoji: '✈️', colore: '#06b6d4' },
    { id: 'studio',          nome: 'Studio',           emoji: '🎓', colore: '#84cc16' },
    { id: 'contanti',        nome: 'Contanti',         emoji: '💶', colore: '#94a3b8' },
    { id: 'trasferimenti',   nome: 'Trasferimenti',    emoji: '🔄', colore: '#64748b' },
    { id: 'banca',           nome: 'Banca & tasse',    emoji: '🏦', colore: '#a8a29e' },
    { id: 'entrate',         nome: 'Entrate',          emoji: '💰', colore: '#10b981' },
    { id: 'altro',           nome: 'Altro',            emoji: '❓', colore: '#6b7280' }
  ];

  // tipo: need = necessaria, want = voluttuaria, other = neutra, excl = esclusa dai totali, income = entrata
  var CATEGORIE = [
    // CIBO
    { id: 'spesa',          macro: 'cibo', nome: 'Spesa alimentare',        tipo: 'need', hint: 'supermercati, alimentari, panetterie' },
    { id: 'colazione_bar',  macro: 'cibo', nome: 'Colazione & bar',         tipo: 'want', hint: 'caffè, brioche, bar di giorno' },
    { id: 'pranzo',         macro: 'cibo', nome: 'Pranzo fuori',            tipo: 'want', hint: 'ristorante/fast food tra le 11 e le 16' },
    { id: 'cena',           macro: 'cibo', nome: 'Cena fuori',              tipo: 'want', hint: 'ristorante/pizzeria la sera' },
    { id: 'pasto_fuori',    macro: 'cibo', nome: 'Pasto fuori (orario n.d.)', tipo: 'want', hint: 'ristoranti quando la banca non dà l\'orario' },
    { id: 'delivery',       macro: 'cibo', nome: 'Cibo a domicilio',        tipo: 'want', hint: 'Deliveroo, Glovo, Just Eat' },
    // TRASPORTI
    { id: 'mezzi',          macro: 'trasporti', nome: 'Mezzi pubblici',     tipo: 'need', hint: 'Trenord, ATM, ATB, bus' },
    { id: 'carburante',     macro: 'trasporti', nome: 'Carburante',         tipo: 'need' },
    { id: 'pedaggi_parcheggi', macro: 'trasporti', nome: 'Pedaggi & parcheggi', tipo: 'need' },
    { id: 'auto',           macro: 'trasporti', nome: 'Auto: assicurazione & manutenzione', tipo: 'need' },
    { id: 'taxi',           macro: 'trasporti', nome: 'Taxi & Uber',        tipo: 'want' },
    { id: 'sharing',        macro: 'trasporti', nome: 'Bike & monopattini', tipo: 'want' },
    // ABBONAMENTI
    { id: 'streaming',      macro: 'abbonamenti', nome: 'Streaming video & musica', tipo: 'want', hint: 'Netflix, Spotify, Disney+, DAZN' },
    { id: 'software_ai',    macro: 'abbonamenti', nome: 'Software, cloud & AI',     tipo: 'want', hint: 'ChatGPT, Claude, iCloud, Google One' },
    { id: 'gaming_abb',     macro: 'abbonamenti', nome: 'Abbonamenti gaming',       tipo: 'want', hint: 'PS Plus, Game Pass' },
    { id: 'telefonia',      macro: 'abbonamenti', nome: 'Telefono & internet',      tipo: 'need' },
    { id: 'palestra',       macro: 'abbonamenti', nome: 'Palestra & sport',         tipo: 'want' },
    { id: 'altri_abb',      macro: 'abbonamenti', nome: 'Altri abbonamenti',        tipo: 'want' },
    // ACQUISTI ONLINE
    { id: 'amazon',         macro: 'online', nome: 'Amazon',                    tipo: 'want' },
    { id: 'marketplace',    macro: 'online', nome: 'Moda & marketplace online', tipo: 'want', hint: 'Zalando, Vinted, Shein, eBay' },
    { id: 'giochi_digitali',macro: 'online', nome: 'Giochi & app digitali',     tipo: 'want', hint: 'Steam, PlayStation Store, App Store' },
    { id: 'servizi_online', macro: 'online', nome: 'Servizi & acquisti su siti',tipo: 'want', hint: 'acquisti generici su siti web' },
    // NEGOZI
    { id: 'abbigliamento',  macro: 'shopping', nome: 'Abbigliamento & scarpe', tipo: 'want' },
    { id: 'elettronica',    macro: 'shopping', nome: 'Elettronica',            tipo: 'want' },
    { id: 'casa_arredo',    macro: 'shopping', nome: 'Casa, arredo & animali', tipo: 'want' },
    { id: 'libri',          macro: 'shopping', nome: 'Libri & cartoleria',     tipo: 'want' },
    { id: 'sport_neg',      macro: 'shopping', nome: 'Articoli sportivi',      tipo: 'want' },
    { id: 'tabacchi',       macro: 'shopping', nome: 'Tabacchi & edicola',     tipo: 'want' },
    { id: 'altri_negozi',   macro: 'shopping', nome: 'Altri negozi',           tipo: 'want' },
    // CASA
    { id: 'bollette',       macro: 'casa', nome: 'Luce, gas & acqua',     tipo: 'need' },
    { id: 'affitto',        macro: 'casa', nome: 'Affitto & condominio',  tipo: 'need' },
    // SALUTE
    { id: 'farmacia',       macro: 'salute', nome: 'Farmacia',                 tipo: 'need' },
    { id: 'medico',         macro: 'salute', nome: 'Visite & salute',          tipo: 'need' },
    { id: 'cura_persona',   macro: 'salute', nome: 'Barbiere & cura persona',  tipo: 'want' },
    // SVAGO
    { id: 'cinema_eventi',  macro: 'svago', nome: 'Cinema, concerti & eventi', tipo: 'want' },
    { id: 'uscite_serali',  macro: 'svago', nome: 'Pub, cocktail & serate',    tipo: 'want' },
    { id: 'scommesse',      macro: 'svago', nome: 'Scommesse & giochi',        tipo: 'want' },
    // VIAGGI
    { id: 'voli',           macro: 'viaggi', nome: 'Voli',               tipo: 'want' },
    { id: 'alloggi',        macro: 'viaggi', nome: 'Hotel & alloggi',    tipo: 'want' },
    { id: 'treni_lunghi',   macro: 'viaggi', nome: 'Treni alta velocità',tipo: 'want' },
    // STUDIO
    { id: 'universita',     macro: 'studio', nome: 'Università & corsi', tipo: 'need' },
    // CONTANTI / TRASFERIMENTI / BANCA
    { id: 'prelievi',       macro: 'contanti', nome: 'Prelievi contanti', tipo: 'other' },
    { id: 'bonifici_out',   macro: 'trasferimenti', nome: 'Bonifici inviati', tipo: 'other' },
    { id: 'wallet',         macro: 'trasferimenti', nome: 'Ricariche Satispay/PayPal/carte', tipo: 'other' },
    { id: 'giroconto',      macro: 'trasferimenti', nome: 'Giroconti tra tuoi conti (esclusi)', tipo: 'excl' },
    { id: 'commissioni',    macro: 'banca', nome: 'Commissioni & bolli', tipo: 'need' },
    { id: 'tasse',          macro: 'banca', nome: 'Tasse & PagoPA',      tipo: 'need' },
    // ENTRATE
    { id: 'stipendio',      macro: 'entrate', nome: 'Stipendio',          tipo: 'income' },
    { id: 'rimborsi',       macro: 'entrate', nome: 'Rimborsi & resi',    tipo: 'income' },
    { id: 'bonifici_in',    macro: 'entrate', nome: 'Bonifici ricevuti',  tipo: 'income' },
    { id: 'vincite',        macro: 'entrate', nome: 'Vincite',            tipo: 'income' },
    { id: 'altre_entrate',  macro: 'entrate', nome: 'Altre entrate',      tipo: 'income' },
    // ALTRO
    { id: 'da_classificare',macro: 'altro', nome: 'Da classificare',      tipo: 'want' }
  ];

  var BY_ID = {}, MACRO_BY_ID = {};
  CATEGORIE.forEach(function (c) { BY_ID[c.id] = c; });
  MACRO.forEach(function (m) { MACRO_BY_ID[m.id] = m; });

  // ------------------------------------------------ DIZIONARIO ESERCENTI
  // Ordine = priorità (il primo che corrisponde vince). Regex su testo minuscolo pulito.
  var R = function (s) { return new RegExp(s, 'i'); };
  var USCITE = [
    // trasferimenti tra tuoi conti prima di tutto
    [R('giro ?conto|trasferimento tra (i )?(tuoi|miei) conti|trasferimento interno|ricarica isyflash|ricarica carta isy'), 'giroconto'],
    // abbonamenti (prima di amazon/xbox/apple generici)
    [R('amazon prime|prime ?video|primevideo|amazon digital.*prime'), 'streaming'],
    [R('netflix|disney ?(plus|\\+)|\\bdazn\\b|now ?tv|\\bsky (italia|tv|go)|spotify|apple ?music|youtube ?(premium|music)|google \\*youtube|crunchyroll|paramount|\\btidal\\b|deezer|audible|timvision|mediaset ?infinity|rakuten tv|mubi'), 'streaming'],
    [R('playstation ?plus|ps ?plus|game ?pass|xbox live|nintendo switch online|ea play|ubisoft ?\\+|geforce ?now'), 'gaming_abb'],
    [R('openai|chatgpt|anthropic|claude\\.ai|\\bclaude\\b|google ?one|google \\*google storage|google storage|icloud|apple\\.com/bill|microsoft ?365|office ?365|\\badobe|\\bnotion|github|dropbox|\\bcanva\\b|grammarly|duolingo|perplexity|midjourney|cursor\\b|\\bgroq\\b|vercel|1password|nordvpn|expressvpn|proton|surfshark|chess\\.com'), 'software_ai'],
    [R('\\btim\\b|telecom italia|vodafone|iliad|wind ?tre|windtre|\\bwind\\b|\\bho\\.? ?mobile|very ?mobile|\\bkena\\b|fastweb|coop ?voce|poste ?mobile|spusu|lyca|tiscali|\\beolo\\b|linkem|sky wifi'), 'telefonia'],
    [R('palestra|\\bgym\\b|fitness|virgin active|mcfit|fit ?express|anytime fitness|crossfit|piscina|wellness|centro sportivo|sport ?club|technogym|getfit|stecca'), 'palestra'],
    // cibo
    [R('deliveroo|glovo|just ?eat|uber\\W*eats|cosaporto|foodora'), 'delivery'],
    [R('esselunga|\\bcoop\\b|ipercoop|\\bconad|carrefour|\\blidl|eurospin|\\bpam\\b|pam panorama|panorama|\\baldi\\b|\\bpenny\\b|bennet|famila|tigros|iperal|il gigante|\\bunes\\b|\\bu2\\b|\\bcrai\\b|despar|interspar|eurospar|\\bsigma\\b|\\bmd\\b|todis|carrefour express|in.?s mercato|naturasi|basko|cadoro|ali.?supermercati|prix|dok\\b|tuodi|lombardini|iper ?la grande|supermercat|minimarket|market\\b|alimentari|macelleria|salumeria|panific|panetteria|\\bforno\\b|fruttivendol|ortofrutt|pescheria|gastronomia|everli|cortilia|esselunga ?a ?casa'), 'spesa'],
    [R('\\bpub\\b|birreria|brewery|birrificio|cocktail|discoteca|disco\\b|\\bclub\\b|lounge|enoteca|wine ?bar|aperitiv|bistrot? ?bar|night'), 'uscite_serali'],
    [R('ristorant|trattoria|osteria|pizzeria|\\bpizz|sushi|\\bkebab|\\bpoke|burger|hamburger|mc ?donald|burger king|\\bkfc\\b|old wild west|roadhouse|spontini|autogrill|piadin|paninoteca|panini|rosticceria|tavola calda|\\bramen|bistrot|braceria|steakhouse|\\bwok\\b|\\bbbq\\b|pokè|poké|china ?town|ristoro|mensa|self ?service ristor|camst|chef express|cigierre|flunch|five guys|pescaria|la piadineria|signorvino|all you can eat'), 'pasto_fuori'],
    [R('\\bbar\\b|bar\\s|caff[eè]|caffetteria|pasticceria|starbucks|gelateria|gelato|bakery|cornetteria|cioccolat|panificio bar|lavazza|segafredo|illy caff[eè]|arnold coffee|espresso'), 'colazione_bar'],
    // trasporti
    [R('trenord|\\batm milano|\\batm spa|azienda trasporti milanesi|\\batb\\b|atb (bergamo|mobilita)|bergamo trasporti|autoguidovie|\\barriva\\b|\\bstav\\b|\\bsai\\b trasporti|tper|\\bgtt\\b|\\batac\\b|cotral|flixbus|itabus|trenitalia(?!.*(frecc|alta velocit))|ferrovie ?nord|mycicero|abbonamento trasporti|metropolitana|\\bmetro\\b|funicolare'), 'mezzi'],
    [R('\\bitalo\\b|italo treno|\\bntv\\b|frecciarossa|frecciargento|freccia|trenitalia.*(frecc|alta velocit)'), 'treni_lunghi'],
    [R('\\beni\\b(?!.*(plenitude|gas e luce))|enilive|eni ?station|\\bq8\\b|\\bip\\b|\\bip ?matic|tamoil|\\besso\\b|\\bshell\\b|\\bapi\\b|agip|totalerg|repsol|carburant|benzina|distributore|stazione di servizio|keropetrol|petrol'), 'carburante'],
    [R('telepass|autostrad|pedaggi|parcheggi|parking|easypark|\\bsaba\\b|apcoa|\\barea c\\b|\\bztl\\b|sosta|\\bunipolmove'), 'pedaggi_parcheggi'],
    [R('assicuraz|unipol(?!move)|generali|allianz|prima ?assicura|prima\\.it|genertel|linear|\\bverti\\b|conte\\.it|zurich connect|meccanico|gommist|officina|carrozzeria|revisione auto|autolavaggio'), 'auto'],
    [R('\\buber\\b(?!\\W*eats)|free ?now|\\btaxi|wetaxi|itaxi|appTaxi|blablacar|\\bbolt\\b|radiotaxi'), 'taxi'],
    [R('\\blime\\b|\\bbird\\b|\\bdott\\b|\\btier\\b|bikemi|helbiz|\\bvoi\\b|share ?now|\\benjoy\\b|\\bzity\\b|getaround|ridemovi|mobike'), 'sharing'],
    // svago
    [R('goldbet|\\bsnai\\b|sisal|lottomatica|eurobet|bet ?365|betfair|\\bbetflag|planetwin|\\bbwin\\b|william hill|starcasino|pokerstars|gratta|superenalotto|\\blotto\\b|better\\b|scommess'), 'scommesse'],
    [R('cinema|\\buci\\b|the space|arcadia|notorious|ticketone|vivaticket|ticketmaster|dice\\.fm|eventbrite|teatro|museo|musei|concert|stadio|bowling|escape ?room|luna ?park|gardaland|mirabilandia|acquario|mostra|fiera\\b|biglietteria'), 'cinema_eventi'],
    // viaggi
    [R('ryanair|easyjet|wizz ?air|ita airways|alitalia|vueling|volotea|lufthansa|air france|\\bklm\\b|aeroport|skyscanner|edreams|volagratis|lastminute|opodo|emirates|turkish airlines'), 'voli'],
    [R('booking\\.com|\\bbooking\\b|airbnb|\\bhotel|hostel|ostello|b ?& ?b|\\bbnb\\b|expedia|trivago|agoda|hotels\\.com|resort|residence|agriturismo'), 'alloggi'],
    // online (dopo gli abbonamenti!)
    [R('playstation ?network|\\bpsn\\b|sony interactive|playstation ?store|\\bsteam|valve|epic ?games|nintendo|\\bxbox|microsoft ?\\*? ?store|instant ?gaming|\\beneba|\\bg2a\\b|gog\\.com|humble|riot games|blizzard|battle\\.net|mojang|minecraft|roblox|supercell|google ?play|google \\*|app ?store|apple\\.com|itunes|kindle'), 'giochi_digitali'],
    [R('amazon|\\bamzn|amazon ?mktp|amazon ?marketplace|amazon\\.it'), 'amazon'],
    [R('\\bebay\\b|vinted|subito\\.it|aliexpress|\\bshein|\\btemu\\b|\\bwish\\b|zalando|\\basos\\b|\\byoox|about ?you|veepee|privalia|\\betsy|wallapop|\\bzara\\.com|\\bfarfetch'), 'marketplace'],
    // negozi
    [R('mediaworld|media ?world|unieuro|euronics|\\bexpert\\b|trony|\\bcomet\\b|apple store|samsung|gamestop|\\bnew ?game|\\bdatabank'), 'elettronica'],
    [R('decathlon|cisalfa|sportler|intersport|sport ?specialist|\\bdf sport|maxi ?sport'), 'sport_neg'],
    [R('\\bzara\\b|h ?& ?m\\b|\\bhm\\b|\\bovs\\b|primark|bershka|pull ?& ?bear|stradivarius|uniqlo|calzedonia|intimissimi|tezenis|benetton|\\bnike\\b|adidas|foot ?locker|\\bjd ?sports|scarpe|calzature|piazza italia|terranova|carpisa|\\bguess\\b|levi|abbigliament|boutique|outlet|\\bcolmar|\\bcarhartt|\\bvans\\b|deichmann|pittarello|\\bnewyorker|celio|\\bdecimas'), 'abbigliamento'],
    [R('\\bikea|leroy ?merlin|bricoman|\\bbrico|\\bobi\\b|maisons du monde|flying ?tiger|\\btiger\\b|mondo convenienza|kasanova|coin casa|\\baction\\b|\\btedi\\b|\\bnormal\\b|arcaplanet|maxi ?zoo|\\bpet ?store|\\bacqua ?& ?sapone|tigot[aà]|\\bcaddy'), 'casa_arredo'],
    [R('feltrinelli|mondadori|\\bgiunti|libreria|\\bibs\\b|hoepli|cartoleria|cartolibreria|mondadori ?store'), 'libri'],
    [R('tabacc|\\bedicola|\\btabaccheria'), 'tabacchi'],
    // casa
    [R('\\benel\\b|enel energia|servizio elettrico|\\ba2a\\b|\\bhera\\b|\\biren\\b|edison|plenitude|eni gas|sorgenia|\\bacea\\b|engie|illumia|octopus|e\\.on|eon energia|uniacque|brianzacque|metropolitana milanese|\\bmm spa|acquedott|bolletta|gas e luce'), 'bollette'],
    [R('affitto|canone (di )?locazione|locazione|condomin'), 'affitto'],
    // salute
    [R('farmaci|parafarmac'), 'farmacia'],
    [R('\\bmedic|\\bdott\\.|dottor|dentist|odontoiatr|poliambulator|ospedal|clinica|centro diagnostic|laboratorio analisi|ticket sanitario|fisioterap|\\bottica|optical|psicolog|veterinar|asst\\b|\\bats\\b'), 'medico'],
    [R('barbier|barber|parrucch|\\bhair|estetica|\\bnails?\\b|sephora|douglas|\\bkiko|beauty|profumeria|\\bmarionnaud'), 'cura_persona'],
    // studio
    [R('universit|\\bunimi\\b|unimib|bicocca|politecnico|tasse universitarie|\\bdsu\\b|erasmus|coursera|\\budemy|\\bedx\\b|wall ?street ?english|\\bwse\\b|cambridge|\\bielts|toefl|\\bcs50'), 'universita'],
    // banca e tasse
    [R('pago ?pa|pagopa|\\bf24\\b|agenzia (delle )?entrate|\\btari\\b|\\bimu\\b|comune di|\\binps\\b|motorizzazione|bollo auto|aci\\b'), 'tasse'],
    [R('commission|canone (mensile|conto|carta)|spese tenuta|imposta di bollo|\\bbollo\\b|interessi passivi|costo carta|spese (per )?bonifico|competenze di chiusura'), 'commissioni'],
    [R('prelievo|prel\\.|cash withdrawal|atm withdrawal|bancomat prel'), 'prelievi'],
    [R('satispay|paypal.*ricarica|ricarica.*paypal|\\brevolut\\b|\\bhype\\b|\\bn26\\b|postepay|ricarica (carta|prepagata)|\\btop ?-?up\\b|\\bwise\\b|bancomat pay'), 'wallet'],
    [R('bonifico|sepa credit|\\bsct\\b|instant transfer|disposizione|giro a favore'), 'bonifici_out']
  ];

  var ENTRATE = [
    [R('giro ?conto|trasferimento tra (i )?(tuoi|miei) conti|trasferimento interno'), 'giroconto'],
    [R('stipendi|emolument|retribuz|busta paga|salario|cedolino|payroll|competenze (mese|di)|mensilit'), 'stipendio'],
    [R('goldbet|\\bsnai\\b|sisal|lottomatica|eurobet|bet ?365|betflag|planetwin|vincit'), 'vincite'],
    [R('rimbors|storno|refund|\\breso\\b|chargeback|cashback|accredito reso|rimborso'), 'rimborsi'],
    [R('bonifico|sepa|\\bsct\\b|giro a favore|disposizione|instant transfer|satispay|paypal'), 'bonifici_in']
  ];

  // ------------------------------------------------ CODICI MCC (ISO 18245)
  function daMcc(mcc) {
    var m = parseInt(mcc, 10);
    if (!m) return null;
    if (m >= 3000 && m <= 3350) return 'voli';
    if (m >= 3351 && m <= 3500) return 'auto';           // noleggi auto
    if (m >= 3501 && m <= 3999) return 'alloggi';
    var T = {
      5411: 'spesa', 5422: 'spesa', 5441: 'spesa', 5451: 'spesa', 5462: 'spesa', 5499: 'spesa', 5300: 'spesa',
      5812: 'pasto_fuori', 5814: 'pasto_fuori', 5811: 'pasto_fuori', 5813: 'uscite_serali',
      4111: 'mezzi', 4112: 'treni_lunghi', 4131: 'mezzi', 4011: 'mezzi', 4121: 'taxi', 4784: 'pedaggi_parcheggi', 7523: 'pedaggi_parcheggi',
      5541: 'carburante', 5542: 'carburante', 5983: 'carburante', 7538: 'auto', 7542: 'auto', 5533: 'auto', 6300: 'auto', 7512: 'auto',
      4511: 'voli', 4582: 'voli', 4722: 'alloggi', 7011: 'alloggi',
      4814: 'telefonia', 4812: 'telefonia', 4816: 'servizi_online', 4899: 'streaming', 4900: 'bollette',
      5815: 'giochi_digitali', 5816: 'giochi_digitali', 5817: 'giochi_digitali', 5818: 'software_ai', 5734: 'giochi_digitali',
      5732: 'elettronica', 5722: 'elettronica', 5045: 'elettronica', 5946: 'elettronica',
      5311: 'altri_negozi', 5310: 'altri_negozi', 5331: 'casa_arredo', 5399: 'altri_negozi',
      5611: 'abbigliamento', 5621: 'abbigliamento', 5631: 'abbigliamento', 5641: 'abbigliamento', 5651: 'abbigliamento', 5655: 'sport_neg', 5661: 'abbigliamento', 5691: 'abbigliamento', 5699: 'abbigliamento', 5948: 'abbigliamento',
      5712: 'casa_arredo', 5719: 'casa_arredo', 5200: 'casa_arredo', 5211: 'casa_arredo', 5251: 'casa_arredo', 5261: 'casa_arredo', 5995: 'casa_arredo',
      5941: 'sport_neg', 5942: 'libri', 5943: 'libri', 5994: 'tabacchi', 5993: 'tabacchi',
      5912: 'farmacia', 5122: 'farmacia', 8011: 'medico', 8021: 'medico', 8031: 'medico', 8041: 'medico', 8042: 'medico', 8043: 'medico', 8049: 'medico', 8050: 'medico', 8062: 'medico', 8071: 'medico', 8099: 'medico',
      7230: 'cura_persona', 7297: 'cura_persona', 7298: 'cura_persona', 5977: 'cura_persona',
      7832: 'cinema_eventi', 7922: 'cinema_eventi', 7929: 'cinema_eventi', 7991: 'cinema_eventi', 7996: 'cinema_eventi', 7998: 'cinema_eventi', 7933: 'cinema_eventi',
      7997: 'palestra', 7941: 'palestra', 7992: 'palestra',
      7995: 'scommesse', 7800: 'scommesse', 7801: 'scommesse', 7802: 'scommesse',
      8220: 'universita', 8299: 'universita', 8211: 'universita', 8241: 'universita', 8244: 'universita', 8249: 'universita',
      6010: 'prelievi', 6011: 'prelievi', 6012: 'wallet', 6051: 'wallet', 6540: 'wallet',
      9311: 'tasse', 9222: 'tasse', 9399: 'tasse', 9402: 'tasse',
      5964: 'servizi_online', 5965: 'servizi_online', 5966: 'servizi_online', 5967: 'servizi_online', 5968: 'altri_abb', 5969: 'servizi_online'
    };
    return T[m] || null;
  }

  // ------------------------------------------------ PULIZIA TESTO
  function pulisci(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[‘’]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  var PREFISSI = /^(pagamento|pag\.?|acquisto|op\.?|operazione|addebito|addebito diretto|sdd|pos|carta|tramite|con|su|di|del|internet|e-?commerce|contactless|nfc|apple ?pay|google ?pay|samsung ?pay|n\.|nr\.?|numero|virtuale|debito|isy\w*)\b\s*/i;
  var INTERMEDIARI = /^(paypal|pp|sumup|sq|zettle|nexi|stripe|satispay|sp|izettle|mollie|adyen|klarna|scalapay)\s*\*\s*/i;

  // Estrae un nome di esercente leggibile e una chiave stabile per le regole
  function esercente(desc, controparte) {
    var s = String(controparte || '').trim();
    var raw = String(desc || '');
    if (!s) {
      var m = raw.match(/(?:presso|c\/o|\bat\b|esercente:?|beneficiario:?|a favore di|favore)\s+(.+)/i);
      s = m ? m[1] : raw;
    }
    s = s
      .replace(/\b(carta|card)\s*(n\.?|nr\.?)?\s*[\*x\d ]{4,}/ig, ' ')
      .replace(/\*{2,}\d+/g, ' ')
      .replace(/\b\d{1,2}[\/.\-]\d{1,2}([\/.\-]\d{2,4})?\b/g, ' ')
      .replace(/\b(ore|h)\s*\d{1,2}[:.]\d{2}\b/ig, ' ')
      .replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ')
      .replace(/\b\d+[.,]\d{2}\s*(eur|euro|€)?/ig, ' ')
      .replace(/\b(eur|euro)\b/ig, ' ')
      .replace(/\b(del|il|in data|data)\b\s*$/i, ' ')
      .replace(/\s+/g, ' ').trim();
    var prev;
    do { prev = s; s = s.replace(PREFISSI, '').trim(); } while (s !== prev);
    var nome = s.replace(INTERMEDIARI, '').trim() || s;
    var chiave = nome.toLowerCase()
      .replace(/[^a-zà-ú0-9&' ]/gi, ' ')
      .replace(/\S*\d\S*/g, ' ')
      .replace(/\b(srl|s\.r\.l|spa|s\.p\.a|snc|sas|ltd|gmbh|inc|llc|bv|sa|it|ita|italia|milano|mi|bergamo|bg|seriate|roma|torino|eu|com)\b/g, ' ')
      .replace(/\s+/g, ' ').trim()
      .split(' ').slice(0, 3).join(' ');
    nome = nome.split(' ').slice(0, 5).join(' ');
    nome = nome.toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); });
    return { nome: nome || 'Sconosciuto', chiave: chiave || pulisci(raw).slice(0, 24) };
  }

  function estraiOra(desc, oraData) {
    if (oraData && /^\d{1,2}:\d{2}/.test(oraData)) return oraData.slice(0, 5);
    var s = String(desc || '');
    var m = s.match(/\b(?:ore|h\.?|alle)\s*(\d{1,2})[:.](\d{2})\b/i) || s.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\b/);
    if (!m) return '';
    var h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) return '';
    return (h < 10 ? '0' : '') + h + ':' + m[2];
  }

  var ONLINE = /(www\.|https?:|\.com\b|\.it\b|\.eu\b|\.net\b|\.io\b|\.ai\b|paypal|amazon|\bamzn|online|e-?commerce|internet|web\b|app ?store|apple\.com|google ?\*|google ?play|\bsteam|playstation ?(network|store)|netflix|spotify|\bshop\b.*\bonline|ecomm|stripe|klarna|scalapay|zalando|vinted|shein|temu|aliexpress|ebay|booking\.com|airbnb|ryanair|easyjet|openai|anthropic|deliveroo|glovo|just ?eat|uber\W*eats)/i;

  function canale(testo, catId, mcc) {
    var c = BY_ID[catId];
    if (!c) return 'n.d.';
    if (c.tipo === 'income' || c.macro === 'trasferimenti' || c.macro === 'contanti' || c.macro === 'banca') return 'n.d.';
    if (c.macro === 'online' || c.macro === 'abbonamenti' && catId !== 'palestra' || catId === 'delivery') return 'online';
    var m = parseInt(mcc, 10);
    if (m >= 5964 && m <= 5969 || m >= 5815 && m <= 5818 || m === 4816) return 'online';
    if (ONLINE.test(testo)) return 'online';
    return 'negozio';
  }

  // Pranzo / cena / colazione in base all'orario (se la banca lo fornisce)
  function affinaPasto(catId, ora, importo) {
    var abs = Math.abs(importo);
    var h = -1;
    if (ora) { var p = ora.split(':'); h = +p[0] + (+p[1]) / 60; }
    if (catId === 'pasto_fuori') {
      if (h < 0) return abs > 0 && abs <= 4.5 ? 'colazione_bar' : 'pasto_fuori';
      if (h >= 5 && h < 11) return 'colazione_bar';
      if (h >= 11 && h < 16) return 'pranzo';
      if (h >= 16 && h < 18.5) return abs <= 8 ? 'colazione_bar' : 'cena';
      return 'cena';
    }
    if (catId === 'colazione_bar') {
      if (h >= 0) {
        if (h >= 11.5 && h < 15.5 && abs >= 7) return 'pranzo';
        if (h >= 19 || h < 5) return abs >= 18 ? 'cena' : 'uscite_serali';
      } else if (abs >= 15) return 'pasto_fuori';
      return 'colazione_bar';
    }
    return catId;
  }

  /**
   * Classifica un movimento.
   * tx = { descrizione, controparte, importo (negativo = uscita), mcc, ora }
   * regole = [{ chiave: 'esselunga', categoria: 'spesa' }, ...]  (dalle tue correzioni)
   * ritorna { categoria, fonte, canale, esercente, chiave, ora }
   */
  function classifica(tx, regole) {
    var desc = tx.descrizione || '';
    var testo = pulisci([tx.controparte, desc].filter(Boolean).join(' '));
    var es = esercente(desc, tx.controparte);
    var ora = estraiOra(desc, tx.ora);
    var importo = Number(tx.importo) || 0;
    var entrata = importo > 0;
    var cat = null, fonte = '';

    // 1. regole personali
    if (regole && regole.length) {
      for (var i = 0; i < regole.length; i++) {
        var k = String(regole[i].chiave || '').toLowerCase().trim();
        if (k && (es.chiave === k || testo.indexOf(k) >= 0) && BY_ID[regole[i].categoria]) {
          var rc = BY_ID[regole[i].categoria];
          if ((rc.tipo === 'income') === entrata || rc.tipo === 'excl') { cat = rc.id; fonte = 'regola'; break; }
        }
      }
    }
    // 2. dizionario
    if (!cat) {
      var lista = entrata ? ENTRATE : USCITE;
      var testoPulito = testo.replace(INTERMEDIARI, '');
      for (var j = 0; j < lista.length; j++) {
        if (lista[j][0].test(testoPulito)) { cat = lista[j][1]; fonte = 'dizionario'; break; }
      }
      // un'entrata da un esercente noto (es. Amazon) = rimborso
      if (entrata && (!cat || cat === 'bonifici_in')) {
        for (var q = 0; q < USCITE.length; q++) {
          var cid = USCITE[q][1];
          if (cid !== 'bonifici_out' && cid !== 'wallet' && cid !== 'giroconto' && USCITE[q][0].test(testoPulito) && !/bonifico/.test(testoPulito)) { cat = 'rimborsi'; fonte = 'dizionario'; break; }
        }
      }
    }
    // 3. MCC
    if (!cat && !entrata) {
      var dm = daMcc(tx.mcc);
      if (dm) { cat = dm; fonte = 'mcc'; }
    }
    // 4. ripiego
    if (!cat) {
      if (entrata) { cat = 'altre_entrate'; fonte = 'ripiego'; }
      else if (ONLINE.test(testo)) { cat = 'servizi_online'; fonte = 'ripiego'; }
      else { cat = 'da_classificare'; fonte = 'ripiego'; }
    }
    if (fonte !== 'regola') cat = affinaPasto(cat, ora, importo);
    return { categoria: cat, fonte: fonte, canale: canale(testo, cat, tx.mcc), esercente: es.nome, chiave: es.chiave, ora: ora };
  }

  return {
    MACRO: MACRO, CATEGORIE: CATEGORIE, BY_ID: BY_ID, MACRO_BY_ID: MACRO_BY_ID,
    classifica: classifica, esercente: esercente, estraiOra: estraiOra, affinaPasto: affinaPasto, daMcc: daMcc,
    canale: canale, pulisci: pulisci
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Cat;
