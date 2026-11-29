# Gruzzolo: guida all'installazione

App per il telefono che legge i movimenti di **isybank** in sola lettura, tramite open banking (PSD2, Enable Banking). Li categorizza da sola e ti mostra dove vanno i soldi, gli abbonamenti e dove puoi risparmiare.
La password della banca non passa mai dall'app: il permesso lo dai tu dall'app isybank e lo puoi revocare quando vuoi.

```
isybank ──(PSD2, sola lettura)──▶ Enable Banking ──▶ Google Apps Script ──▶ Google Sheet
                                                       (ogni 4 ore)              │
                                         📱 Gruzzolo (PWA su GitHub Pages) ◀──────┘
                                         + CSV/Excel di supporto
```

Contenuto dello zip:
- `apps-script/`: il "cervello". `Code.gs` (collegamento alla banca, sincronizzazione, Sheet), `Categorie.gs` (motore delle categorie) e `appsscript.json`
- `www/`: l'app (diventa l'APK Android con Capacitor, oppure la web app su GitHub Pages)
- `.github/workflows/`: costruzione automatica dell'APK e della web app
- `GUIDA.md`: questo file

Tempo: circa 30 minuti la prima volta.

---

## 1. Google Sheet + Apps Script

1. Crea un Google Sheet nuovo e chiamalo **Gruzzolo**.
2. Apri **Estensioni → Apps Script**.
3. Vai su ⚙️ **Impostazioni progetto** e spunta **"Mostra il file manifest appsscript.json nell'editor"**.
4. Nell'editor:
   - sostituisci il contenuto di `Codice.gs` con quello di **`Code.gs`**
   - con **+ → Script** crea un file chiamato `Categorie` e incolla **`Categorie.gs`**
   - apri `appsscript.json` e sostituiscilo con il nostro
5. Salva.

## 2. Pubblica la web app (serve per avere l'URL)

1. Clicca **Esegui il deployment → Nuovo deployment → tipo "App web"**.
2. Imposta *Esegui come*: **Me**. Imposta *Chi ha accesso*: **Chiunque**. Il token protegge comunque i dati.
3. Clicca **Esegui il deployment**, autorizza e copia l'**URL che finisce con `/exec`**.

> Quando in futuro aggiorni il codice, vai su **Gestisci deployment → ✏️ → Versione: Nuova versione**. Così l'URL resta lo stesso. Se crei un deployment nuovo cambia l'URL, e dovresti aggiornarlo anche su Enable Banking.

## 3. Enable Banking

1. Registrati su **https://enablebanking.com** (Control Panel).
2. Vai su **API applications → Add a new application**:
   - Environment: **Production**
   - Name: `Gruzzolo`
   - Allowed redirect URLs: l'**URL `/exec`** del passo 2
   - Descrizione e privacy: scrivi che è un uso personale non commerciale
   - Lascia che sia il pannello a **generare la chiave**. Si scarica un file `.pem` con la **chiave privata**: conservalo bene e non condividerlo.
3. Copia l'**Application ID** (è anche il nome del file `.pem`).
4. Nella pagina dell'app clicca **"Activate by linking accounts"**, scegli **Italia → Isybank** e conferma dall'app isybank. L'applicazione diventa *attiva in modalità ristretta*: legge solo i tuoi conti, ed è gratis per l'uso personale.

> Se la chiave scaricata inizia con `-----BEGIN RSA PRIVATE KEY-----`, convertila così:
> `openssl pkcs8 -topk8 -nocrypt -in vecchia.pem -out chiave.pem`
> (deve iniziare con `-----BEGIN PRIVATE KEY-----`).

## 4. Proprietà dello script

In Apps Script vai su ⚙️ **Impostazioni progetto → Proprietà script → Aggiungi**:

| Proprietà | Valore |
|---|---|
| `EB_APP_ID` | Application ID di Enable Banking |
| `EB_PRIVATE_KEY` | tutto il contenuto del file `.pem`. Va bene anche incollato su una riga sola |
| `REDIRECT_URL` | l'URL `/exec` |
| `EB_ASPSP_NAME` | *(facoltativo)* `Isybank` è già il valore predefinito |
| `GROQ_API_KEY` | *(facoltativo)* attiva l'AI per gli esercenti sconosciuti (vedi passo 8) |

## 5. Setup

1. Nell'editor scegli la funzione **`setup`** e clicca **▶ Esegui**, poi autorizza.
2. Nel **Registro di esecuzione** trovi il **TOKEN**: copialo.
3. Esegui anche **`testCollegamento`**. Deve scrivere "Chiave OK" e mostrare il nome esatto di isybank. Se il nome non è `Isybank`, mettilo in `EB_ASPSP_NAME`.

Nello Sheet compaiono i fogli `Movimenti`, `Regole`, `Esercenti AI` e `Log`.

## 6. L'app sul telefono

**APK Android (consigliato).** A ogni modifica del repository la GitHub Action *Costruisci APK* compila l'app. Ci mette circa 5 minuti.
1. Sul repository apri **Releases** e scarica **Gruzzolo.apk** dall'ultima versione.
2. Aprilo dal telefono e consenti "installa app da fonti sconosciute" per il browser o per l'app File.
3. Gli aggiornamenti si installano sopra la versione vecchia, perché la firma è fissa (`keystore/debug.keystore`).

**In alternativa, la web app (PWA).** Su GitHub vai in **Settings → Pages → Source: GitHub Actions**, poi in **Actions → Pubblica web app → Run workflow**. Infine apri `https://gfler.github.io/Gruzzolo/` e scegli **Aggiungi a schermata Home**.

## 7. Collega la banca dall'app

1. In Gruzzolo apri **⚙️ Impostazioni**, incolla URL `/exec` e token e tocca **Salva e scarica**.
2. Tocca **Collega isybank → Continua su Enable Banking**, poi conferma dall'app isybank.
3. Compare la pagina "✅ isybank collegata" con il numero di movimenti importati (fino a 12 mesi se la banca li fornisce). Torna nell'app.

Da qui in poi è automatico: lo script scarica i movimenti nuovi **ogni 4 ore**, e l'app si aggiorna quando la apri o col tasto ⟳.
Il consenso dura fino a 180 giorni (dipende dalla banca). Quando mancano 14 giorni l'app ti avvisa: tocchi **Rinnova** e lo confermi da isybank.

## 8. (Facoltativo) AI per gli esercenti sconosciuti

Il motore riconosce le categorie in questo ordine:
1. **Le tue regole**: quando correggi una categoria con "applica a tutti", l'app se la ricorda per sempre.
2. **Il dizionario**: più di 400 esercenti italiani (Esselunga, Trenord, Glovo, Steam, Goldbet…).
3. **Il codice MCC** che la banca allega a ogni pagamento con carta (ristorante, supermercato, benzinaio…).
4. **L'AI**, ma solo se attivata: per i nomi strani che restano "da classificare".

Per attivare l'AI crea una chiave gratuita su **console.groq.com** e mettila in `GROQ_API_KEY`. A Groq vengono inviati **solo il nome dell'esercente e l'importo**, mai IBAN o saldo. Le risposte restano salvate nel foglio `Esercenti AI`, così ogni esercente viene chiesto una volta sola.

## 9. CSV / Excel di supporto

Si usano da **⚙️ → Carica CSV / Excel**. Servono per recuperare mesi vecchi o se la banca non risponde.
- L'app riconosce da sola le colonne (data, descrizione, importo oppure entrate/uscite) e ti mostra un'anteprima da confermare.
- I movimenti già arrivati dalla banca (stessa data e stesso importo) vengono **saltati**, quindi non ci sono doppioni.
- Il vecchio formato `.xls` non è supportato: salvalo come `.xlsx` o `.csv`.

---

## Cose da sapere

- **Pranzo o cena:** l'app li distingue **dall'orario del pagamento**. Se isybank, via open banking, non manda l'ora, il movimento finisce in "Pasto fuori (orario n.d.)". In quel caso basta correggerlo una volta, per esempio "la mensa vicino all'università = pranzo", e da lì vale sempre.
- **Movimenti "in attesa":** arrivano quando la banca li contabilizza, di solito dopo 1-2 giorni.
- **Satispay, PayPal, prelievi e bonifici:** la banca non dice cosa hai comprato, quindi finiscono in "Altro/Trasferimenti" e non negli sfizi.
- **Giroconti tra i tuoi conti:** sono esclusi dai totali.
- **Sicurezza:** chi ha l'URL e il token può leggere i movimenti, quindi non condividerli. Per revocare tutto basta togliere il consenso dall'app isybank o eliminare l'applicazione su Enable Banking.

## Problemi comuni

| Messaggio | Soluzione |
|---|---|
| `Mancano EB_APP_ID o EB_PRIVATE_KEY` | Controlla le proprietà dello script (passo 4). |
| `formato PKCS#1` | Converti la chiave con il comando `openssl` del passo 3. |
| `Banca "Isybank" non trovata` | Esegui `testCollegamento` e copia il nome esatto in `EB_ASPSP_NAME`. |
| `Enable Banking 401/403` | La chiave non corrisponde all'Application ID, oppure l'app non è stata attivata con "Activate by linking accounts". |
| `redirect_url not allowed` | L'URL `/exec` su Enable Banking deve essere **identico** a `REDIRECT_URL`. |
| Nessun dato nell'app | Prova URL e token. Gli errori del server finiscono nel foglio `Log`. |
