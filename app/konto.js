// Anmeldung mit dem Vereinskonto, danach liest und schreibt die Seite direkt in der Liste.
// Die Kennungen hier sind nicht geheim: Ohne Anmeldung und Rechte an der Liste geben sie nichts frei.
const EINTRAG = {
  clientId: '571ba8e4-a5b2-4370-84dd-b7231ebbc30e',
  mandant: '2c0a42be-d94b-4253-9743-d5a6f4443e68',
  liste: 'https://graph.microsoft.com/v1.0/sites/fsvzoebingen.sharepoint.com,54b6090b-0efe-402e-9fbd-597e4fbb75d5,5102a63d-0c83-4ad2-84fc-7726cc812787/lists/4baf60f5-dbda-4fcc-9688-c7c13c7f0e4d',
};
EINTRAG.leitung = 'd9ee9b6b-040d-492b-b4d0-a46f327755f8'; // dieses Konto sieht auf der Startseite den Überblick über alle
EINTRAG.sitzungen = EINTRAG.liste.replace(/[^/]+$/, '71dac0ce-e499-48f6-85d1-be71a8595e71');
const RECHTE = ['https://graph.microsoft.com/Lists.SelectedOperations.Selected'];
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const knopf = (text, cls, tun) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = tun; return b; };
const inBerlin = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d); // JJJJ-MM-TT
const tag = v => !v ? '' : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : inBerlin(new Date(v));
const datum = s => s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4);
const speicher = { lies: k => { try { return localStorage.getItem(k); } catch { return null; } }, setze: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

const STATUS = { 'Erledigt': 'erledigt', 'Bin dran': 'in Arbeit' }; // „Brauche Hilfe“ lässt den Status, wie er ist
let msalApp, konto, punkte = [], geladen = null, tab = 'start';
EINTRAG.geraete = EINTRAG.liste.replace(/[^/]+$/, 'a125cec4-92b3-462f-b63e-fe8d2c27dd89');
EINTRAG.pushSchluessel = 'BJjcCyU-2fDzktCRZoq64ZlvwB4u9NRTVk6RkZ4X9OuNpbOLUoAfH7qFcyulQ3ntzFZyNmZvueDIsW2VI_JnEEM';
let sitzungen = null, termin = {}; // sitzungen bleibt null, solange die Seite die Sitzungsliste nicht lesen darf
const meldungen = new Map(); // je Aufgabe: was die Seite gerade dazu anzeigt

class Fehler extends Error { constructor(status) { super('Status ' + status); this.status = status; } }

async function token() {
  try {
    // Ohne verstecktes Fenster, denn das sperren viele Handy-Browser.
    const r = await msalApp.acquireTokenSilent({ scopes: RECHTE, account: konto, cacheLookupPolicy: msal.CacheLookupPolicy.AccessTokenAndRefreshToken });
    return r.accessToken;
  } catch (e) {
    if (e instanceof msal.InteractionRequiredAuthError || e.errorCode === 'no_tokens_found') {
      await msalApp.acquireTokenRedirect({ scopes: RECHTE, account: konto });
      return new Promise(() => {}); // die Seite wechselt gerade zur Anmeldung
    }
    throw e;
  }
}

async function graph(url, optionen = {}) {
  const r = await fetch(url, { ...optionen, cache: 'no-store', headers: { ...optionen.headers, Authorization: 'Bearer ' + await token() } });
  if (!r.ok) throw new Fehler(r.status);
  return r.status === 204 ? null : r.json();
}

const punkt = i => { const f = i.fields; return { nr: i.id, etag: i.eTag, id: f.field_2, typ: f.field_1, was: f.Title ?? '', wer: f.field_3 ?? '', status: f.field_4 || 'offen', bis: tag(f.field_6), seit: tag(f.field_7), kommentar: f.field_9 ?? '', archiv: f.Archiviert === true, von: /^Von: (\d{4}-\d{2}-\d{2})$/m.exec(f.field_9 ?? '')?.[1] ?? '' }; }; // von: erster Tag einer mehrtägigen Info, bis ist dann der letzte
const FELDER = '$expand=fields($select=Title,field_1,field_2,field_3,field_4,field_6,field_7,field_9,Archiviert)';

async function holeAlle(url) {
  const alle = [];
  while (url) { const r = await graph(url); alle.push(...r.value); url = r['@odata.nextLink']; }
  return alle;
}

const holeSitzungen = async () => (await holeAlle(`${EINTRAG.sitzungen}/items?$expand=fields($select=Title,field_1,field_2,field_3,field_6,AnwesendNamen,Uhrzeit,Ort,Tagesordnung)&$top=500`))
  .map(i => ({ nr: i.id, etag: i.eTag, titel: i.fields.Title ?? '', id: i.fields.field_1 ?? '', am: tag(i.fields.field_2), gremium: i.fields.field_3, zeit: i.fields.Uhrzeit ?? '', ort: i.fields.Ort ?? '', ordnung: i.fields.Tagesordnung ?? '', da: namen(i.fields.AnwesendNamen), weg: namen(i.fields.field_6) }));

async function laden() {
  const [auf, sitz] = await Promise.all([holeAlle(`${EINTRAG.liste}/items?${FELDER}&$top=500`), holeSitzungen().catch(() => sitzungen)]);
  punkte = auf.map(punkt); sitzungen = sitz; geladen = new Date(); zeichne();
}

const schreibe = (p, felder) => graph(`${EINTRAG.liste}/items/${p.nr}/fields`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'If-Match': p.etag }, body: JSON.stringify(felder) });

async function melde(nr, was, notiz = '') {
  meldungen.set(nr, { art: 'laeuft' }); zeichne();
  try {
    const p = punkt(await graph(`${EINTRAG.liste}/items/${nr}?${FELDER}`)); // erst den neuesten Stand holen
    if ((p.wer !== konto.name && !(leitet() && was === 'Erledigt')) || ['erledigt', 'storniert'].includes(p.status)) { meldungen.set(nr, { art: 'fehler', text: 'Diese Aufgabe wurde inzwischen geändert. Deine Meldung wurde nicht eingetragen.' }); await laden(); return; }
    const zeileNeu = `${datum(inBerlin(new Date()))} ${konto.name}: ${was}${notiz ? '. ' + notiz : ''}`;
    const vorher = { field_4: p.status, field_9: p.kommentar };
    await schreibe(p, { field_4: STATUS[was] ?? p.status, field_9: p.kommentar ? p.kommentar + '\n' + zeileNeu : zeileNeu });
    const neu = punkt(await graph(`${EINTRAG.liste}/items/${nr}?${FELDER}`));
    meldungen.set(nr, { art: 'da', was, vorher, etag: neu.etag, eigen: p.wer === konto.name });
    punkte = punkte.map(x => x.nr === nr ? neu : x); zeichne();
  } catch (e) { meldungen.set(nr, { art: 'fehler', text: fehlertext(e), noch: () => melde(nr, was, notiz) }); zeichne(); }
}

async function zurueck(nr) {
  const m = meldungen.get(nr);
  meldungen.set(nr, { art: 'laeuft' }); zeichne();
  try { await schreibe({ nr, etag: m.etag }, m.vorher); meldungen.delete(nr); await laden(); }
  catch (e) { meldungen.set(nr, { art: 'fehler', text: e.status === 412 ? 'Der Eintrag wurde inzwischen geändert und lässt sich hier nicht mehr zurücksetzen.' : fehlertext(e) }); zeichne(); }
}

const naechste = () => sitzungen.filter(s => s.gremium === 'Ausschuss' && s.am >= inBerlin(new Date())).sort((a, b) => a.am.localeCompare(b.am))[0];
// Der Ort der letzten Sitzung steht bei einer neuen schon da.
const letzte = () => sitzungen.filter(s => s.gremium === 'Ausschuss' && s.ort).sort((a, b) => b.am.localeCompare(a.am))[0];
// Mitternacht in Berlin, so speichert die Liste ein Datum ohne Uhrzeit.
const mitternacht = t => ['+01:00', '+02:00'].map(z => new Date(`${t}T00:00:00${z}`)).find(d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' }).format(d) === t + ' 00:00').toISOString();

const naechsteNummer = () => Math.max(0, ...sitzungen.map(x => +/^S-(\d{1,4})$/.exec(x.id)?.[1] || 0)) + 1;

async function speichereTermin() {
  const { am, zeit, vorher } = termin, ort = termin.ort.trim();
  if (!am || am < inBerlin(new Date())) { termin.fehler = 'Bitte wähle ein Datum ab heute.'; zeichne(); return; }
  termin = { art: 'laeuft' }; zeichne();
  try {
    sitzungen = await holeSitzungen();
    const s = naechste();
    if (s?.etag !== vorher?.etag) { termin = { fehler: 'Die Sitzung wurde gerade von jemand anderem geändert. Bitte schau noch einmal.' }; zeichne(); return; }
    const jahr = am.slice(0, 4), nummer = naechsteNummer();
    const titel = `${sitzungen.filter(x => x !== s && x.gremium === 'Ausschuss' && x.am.startsWith(jahr)).length + 1}. Ausschusssitzung ${jahr}`;
    const felder = { field_2: mitternacht(am), Uhrzeit: zeit || null, Ort: ort || null }, senden = (url, method, body, mehr) => graph(url, { method, headers: { 'Content-Type': 'application/json', ...mehr }, body: JSON.stringify(body) });
    if (s) await senden(`${EINTRAG.sitzungen}/items/${s.nr}/fields`, 'PATCH', s.am.startsWith(jahr) ? felder : { ...felder, Title: titel }, { 'If-Match': s.etag });
    else await senden(`${EINTRAG.sitzungen}/items`, 'POST', { fields: { ...felder, Title: titel, field_1: 'S-' + nummer, field_3: 'Ausschuss' } });
    sitzungen = await holeSitzungen(); termin = { gut: true };
  } catch (e) {
    termin = { art: 'eingabe', am, zeit, ort, vorher, fehler: e.status === 403 || e.status === 404 ? 'Dein Konto darf hier nichts eintragen. Bitte melde dich beim Vorstand Sport.' : 'Das hat nicht geklappt. Die Sitzung ist nicht eingetragen. Bitte versuche es noch einmal.' };
  }
  zeichne();
}

// Termin löschen: nur die Leitung und nur Sitzungen ab heute. „Rückgängig“ legt den Eintrag mit denselben Angaben neu an.
const kommende = () => sitzungen.filter(x => x.gremium === 'Ausschuss' && x.am >= inBerlin(new Date())).sort((a, b) => a.am.localeCompare(b.am));
const zaehlung = titel => { const m = /^(\d+)(\. Ausschusssitzung (\d{4}))$/.exec(titel); return m && { n: +m[1], rest: m[2] }; };

// Die Nummer im Titel steht in der Einladung. Fällt eine Sitzung weg, rücken die späteren nach.
async function zaehleUm(ab, um) {
  if (!ab) return;
  for (const x of sitzungen) { const z = zaehlung(x.titel); if (z?.rest === ab.rest && z.n >= ab.n) await graph(`${EINTRAG.sitzungen}/items/${x.nr}/fields`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'If-Match': x.etag }, body: JSON.stringify({ Title: z.n + um + z.rest }) }); }
}

async function loescheTermin(s) {
  termin = { art: 'laeuft' }; zeichne();
  try {
    const voll = await graph(`${EINTRAG.sitzungen}/items/${s.nr}?$expand=fields`);
    if (voll.eTag !== s.etag) throw Object.assign(new Error(), { status: 412 });
    await graph(`${EINTRAG.sitzungen}/items/${s.nr}`, { method: 'DELETE', headers: { 'If-Match': s.etag } });
    const fields = Object.fromEntries(Object.entries(voll.fields).filter(([k, v]) => v != null && /^(Title|field_\d+|Uhrzeit|Ort|Tagesordnung|AnwesendNamen)$/.test(k)));
    termin = { weg: { s, fields } };
    sitzungen = sitzungen.filter(x => x.nr !== s.nr); await zaehleUm(zaehlung(s.titel), -1).catch(() => {});
    await laden().catch(zeichne);
  } catch (e) { await laden().catch(() => {}); termin = { fehler: e.status === 412 || e.status === 404 ? 'Die Sitzung wurde gerade von jemand anderem geändert. Bitte schau noch einmal.' : vorbFehler(e) }; zeichne(); }
}

async function holeTerminZurueck() {
  const { weg } = termin; termin = { art: 'laeuft' }; zeichne();
  try {
    await laden();
    await zaehleUm(zaehlung(weg.s.titel), 1).catch(() => {});
    // Die Liste lässt jede Nummer nur einmal zu. Ist sie inzwischen vergeben, bekommt die Sitzung die nächste freie.
    if (sitzungen.some(x => x.id === weg.fields.field_1)) weg.fields.field_1 = 'S-' + naechsteNummer();
    const neuer = await graph(`${EINTRAG.sitzungen}/items`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: weg.fields }) });
    // Kam der Termin aus einer Umfrage, zeigt sie wieder auf die Sitzung.
    const u = umfragen().find(x => gewaehlterTermin(x)?.[1] === weg.s.nr);
    if (u) await schreibe(u, { field_9: u.kommentar.replace(`Sitzung: ${weg.s.nr} `, `Sitzung: ${neuer.id} `) }).catch(() => {});
    termin = { zurueck: true }; await laden().catch(zeichne);
  } catch (e) { termin = { weg, fehler: vorbFehler(e) }; zeichne(); }
}

function loeschfrage() {
  const d = el('div'), r = el('div', 'row'), s = termin.nr ? sitzungen.find(x => x.nr === termin.nr) : null, ab = () => { termin = {}; zeichne(); };
  if (!s) {
    d.append(el('p', 'wo', 'Welche Sitzung möchtest du löschen?'));
    r.append(...kommende().map(x => knopf(termintext(x), '', () => { termin = { art: 'loeschen', nr: x.nr }; zeichne(); })), knopf('Abbrechen', '', ab));
  } else {
    d.append(el('p', 'wo', 'Diese Sitzung löschen?'), el('p', '', termintext(s) + (s.ort ? ' · ' + s.ort : '')));
    if (topZeilen(s).length) d.append(el('p', '', 'Die freigegebene Tagesordnung wird mit gelöscht. Die eingereichten Punkte bleiben erhalten.'));
    r.append(knopf('Ja, löschen', 'p', () => loescheTermin(s)), knopf('Abbrechen', '', ab));
  }
  d.append(r); return d;
}

function terminkarte() {
  const s = naechste(), k = el('section', 'termin');
  k.append(el('h2', '', 'Nächste Sitzung'));
  if (termin.art === 'laeuft') { k.append(el('p', '', 'Einen Moment …')); return k; }
  if (termin.fehler) { const f = el('p', 'warnung', termin.fehler); f.setAttribute('role', 'alert'); k.append(f); }
  if (termin.art === 'loeschen') { k.append(loeschfrage()); return k; }
  if (termin.weg) { const g = el('p', 'wo', `Die Sitzung am ${termintext(termin.weg.s)} ist gelöscht.`); g.setAttribute('role', 'status'); k.append(g, knopf('Rückgängig', 'text', holeTerminZurueck)); }
  if (termin.art === 'eingabe') {
    const feld = (name, typ, k) => { const l = el('label', '', name), i = el('input'); i.type = typ; i.value = termin[k]; i.oninput = () => { termin[k] = i.value; }; l.append(i); return [l, i]; };
    const [d, tagfeld] = feld('Datum', 'date', 'am'), [z] = feld('Uhrzeit', 'time', 'zeit'), [o, ortfeld] = feld('Ort', 'text', 'ort');
    tagfeld.min = inBerlin(new Date()); ortfeld.maxLength = 255;
    const r = el('div', 'row'); r.append(knopf('Speichern', 'p', speichereTermin), knopf('Abbrechen', '', () => { termin = {}; zeichne(); }));
    k.append(d, z, o, r); return k;
  }
  if (s) {
    const tage = Math.round((Date.parse(s.am) - Date.parse(inBerlin(new Date()))) / 864e5);
    k.append(el('p', 'wann', new Date(s.am + 'T12:00Z').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })));
    const wo = [s.zeit && s.zeit + '\u00a0Uhr', s.ort].filter(Boolean).join(' · ');
    if (wo) k.append(el('p', 'wo', wo));
    k.append(el('p', '', tage === 0 ? 'Heute!' : tage === 1 ? 'Morgen!' : `Noch ${tage} Tage`));
    const danach = sitzungen.filter(x => x.gremium === 'Ausschuss' && x.am > s.am).sort((a, b) => a.am.localeCompare(b.am))[0];
    if (danach) k.append(el('p', '', 'Danach: ' + termintext(danach)));
  } else k.append(el('p', 'wo', 'Keine Sitzung geplant'));
  if (termin.gut) { const g = el('p', '', 'Die Sitzung ist eingetragen. Danke!'); g.setAttribute('role', 'status'); k.append(g); }
  if (termin.zurueck) { const g = el('p', '', 'Die Sitzung ist wieder da.'); g.setAttribute('role', 'status'); k.append(g); }
  const n = themen().filter(p => !p.archiv).length, z = el('div', 'row');
  if (topZeilen(s).length) z.append(knopf('Tagesordnung ansehen', 'p', () => gehe('sitzung')));
  else if (leitet()) z.append(knopf('Sitzung vorbereiten' + (n ? ` (${n} ${n === 1 ? 'Punkt' : 'Punkte'})` : ''), 'p', () => gehe('sitzung')));
  else z.append(knopf('Punkt vorschlagen', 'p', () => { gehe('sitzung'); if (!neu.art) neuStart('Thema'); }));
  k.append(z);
  if (!leitet()) return k; // Den Termin trägt nur die Leitung ein.
  const links = el('div', 'links'); k.append(links);
  links.append(knopf(s ? 'Sitzung ändern' : 'Sitzung eintragen', 'text', () => { termin = { art: 'eingabe', am: s?.am ?? '', zeit: s?.zeit ?? '', ort: (s ?? letzte())?.ort ?? '', vorher: s }; zeichne(); document.querySelector('.termin input').focus(); }));
  if (s) links.append(knopf('Sitzung löschen', 'text', () => { const k = kommende(); termin = { art: 'loeschen', nr: k.length === 1 ? k[0].nr : null }; zeichne(); }));
  return k;
}

// Archiv: Der Eintrag bleibt in der Liste und bekommt nur ein Häkchen in der Spalte „Archiviert“.
const eben = new Map(); // was in dieser Ansicht gerade abgelegt oder zurückgeholt wurde, bleibt bis zum Wechsel sichtbar
let sammel = {}, erledigteAuf = false;

async function setzeArchiv(nr, wert) {
  const p = punkt(await graph(`${EINTRAG.liste}/items/${nr}?${FELDER}`));
  if (p.archiv !== wert) await schreibe(p, { Archiviert: wert });
}

async function archiviere(nr, wert) {
  eben.set(nr, { art: 'laeuft' }); zeichne();
  try { await setzeArchiv(nr, wert); eben.set(nr, { art: 'da', wert }); await laden(); }
  catch (e) { eben.set(nr, { art: 'fehler', text: archivfehler(e) }); zeichne(); }
}

const archivfehler = e => e.status === 403 || e.status === 404 ? 'Dein Konto darf hier nichts ändern. Bitte melde dich beim Vorstand Sport.' : 'Das hat nicht geklappt. Bitte versuche es noch einmal.';

async function archiviereViele(nummern, wert) {
  const rest = [...nummern], gut = []; let fehler = 0;
  sammel = { art: 'laeuft', text: `0 von ${nummern.length} …` }; zeichne();
  await Promise.all([1, 2, 3, 4].map(async () => {
    for (let nr; (nr = rest.shift());) {
      try { await setzeArchiv(nr, wert); gut.push(nr); } catch { fehler++; }
      sammel.text = `${gut.length + fehler} von ${nummern.length} …`; zeichne();
    }
  }));
  sammel = { art: 'da', wert, gut, fehler }; await laden().catch(zeichne);
}

function archivknopf(p, weg = 'Archivieren', text = 'Liegt jetzt im Archiv.') {
  const e = eben.get(p.nr);
  if (e?.art === 'laeuft') return el('div', 'box', 'Einen Moment …');
  if (e?.art === 'da' && e.wert === p.archiv) { const b = el('div', 'box', p.archiv ? text : 'Ist wieder da.'); b.setAttribute('role', 'status'); b.append(knopf('Rückgängig', 'text', () => archiviere(p.nr, !p.archiv))); return b; }
  const d = el('div');
  if (e?.art === 'fehler') { const b = el('div', 'box', e.text); b.setAttribute('role', 'alert'); d.append(b); }
  d.append(knopf(p.archiv ? 'Zurückholen' : weg, 'text', () => archiviere(p.nr, !p.archiv)));
  return d;
}

// Neue Aufgaben und Infos. Beide stehen in der Liste „FSV Aufgaben“, Infos aus der App haben eine Nummer mit „I-“.
let neu = {}, personen = null;
const istInfo = p => p.typ === 'Info' && /^I-\d+$/.test(p.id ?? '');
// Wie in melden.mjs: Zählt nur, wenn „Brauche Hilfe“ die letzte Meldung ist.
const brauchtHilfe = p => (p.kommentar.match(/^\d{2}\.\d{2}\.\d{4} [^:\n]+: (Erledigt|Bin dran|Brauche Hilfe)(?=\.|$)/gm) ?? []).at(-1)?.endsWith('Brauche Hilfe') ?? false;
const vorbei = p => !!p.bis && p.bis < inBerlin(new Date());

async function holePersonen() {
  const spalte = (await graph(EINTRAG.liste + '/columns').catch(() => null))?.value?.find(c => c.name === 'field_3');
  personen = [...new Set([konto.name, ...(spalte?.choice?.choices ?? []), ...punkte.map(p => p.wer).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'de'));
}

async function neuStart(typ) {
  neu = angefangen.get(typ) ?? { art: 'eingabe', typ, was: '', wer: konto.name, bis: '', ende: '', ...(typ === 'Thema' ? { platz: neu.platz ?? meinePlaetze()[0] ?? (leitet() ? 'gross' : undefined) } : {}) };
  angefangen.delete(typ);
  if (typ === 'Aufgabe' && !personen) await holePersonen();
  zeichne(); document.querySelector('.neu textarea')?.focus();
}

async function neuSpeichern() {
  const { typ, wer, bis, platz } = neu, was = neu.was.trim().replace(/\s*\n\s*/g, ' '), heute = inBerlin(new Date()), info = typ === 'Info', thema = typ === 'Thema';
  const ende = info && neu.ende !== bis ? neu.ende : '', letzter = ende || bis; // bei mehreren Tagen zählt der letzte
  const fehlt = !was ? (info || thema ? 'Bitte schreib kurz, worum es geht.' : 'Bitte schreib kurz, was zu tun ist.') : tageFehler(bis, ende) ? tageFehler(bis, ende) : letzter && letzter < heute ? 'Bitte wähle ein Datum ab heute.' : '';
  if (fehlt) { neu.fehler = fehlt; zeichne(); return; }
  const eingabe = { ...neu, fehler: '' }; neu = { art: 'laeuft', typ }; zeichne();
  try {
    await laden(); // damit die nächste Nummer stimmt
    const b = info ? 'I' : thema ? 'P' : 'T', nummer = Math.max(0, ...punkte.map(p => +new RegExp(`^${b}-(\\d{1,5})$`).exec(p.id ?? '')?.[1] || 0)) + 1, id = b + '-' + String(nummer).padStart(2, '0');
    const fields = { Title: was, field_1: typ, field_2: id, field_7: mitternacht(heute), field_9: `${datum(heute)} ${konto.name}: Angelegt${PLATZ[platz] ? '\n' + PLATZ[platz] : ''}${ende ? '\nVon: ' + bis : ''}`, ...(letzter ? { field_6: mitternacht(letzter) } : {}), ...(info ? {} : thema ? { field_3: konto.name } : { field_4: 'offen', ...(wer ? { field_3: wer } : {}) }) };
    const da = await graph(EINTRAG.liste + '/items', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
    if (platz && !PLATZ[platz]) { plan.wohin[da.id] = platz; merkePlan(); }
    neu = { art: 'da', typ, nr: da.id, wer, platz };
    await laden().catch(zeichne);
  } catch (e) {
    neu = { ...eingabe, fehler: e.status === 403 || e.status === 404 ? 'Dein Konto darf hier nichts anlegen. Bitte melde dich beim Vorstand Sport.' : 'Das hat nicht geklappt. Es ist nichts eingetragen. Bitte versuche es noch einmal.' }; zeichne();
  }
}

async function neuZurueck() {
  const { nr, typ } = neu; neu = { art: 'laeuft', typ }; zeichne();
  try { await graph(`${EINTRAG.liste}/items/${nr}`, { method: 'DELETE' }); neu = {}; await laden(); }
  catch { neu = { art: 'da', typ, nr, fehler: 'Das hat nicht geklappt. Bitte versuche es noch einmal.' }; zeichne(); }
}

function neubereich(typ) {
  const d = el('section', 'neu');
  if (!typ) { // Startseite: erst fragen, was es werden soll
    if (neu.typ) return neubereich(neu.typ);
    const r = el('div', 'row');
    if (neu.art === 'wahl') { d.classList.add('offen'); d.append(el('h2', '', 'Was möchtest du eintragen?')); r.append(knopf('Aufgabe', '', () => neuStart('Aufgabe')), knopf('Info', '', () => neuStart('Info')), knopf('Abbrechen', '', () => { neu = {}; zeichne(); })); }
    else r.append(knopf('Aufgabe oder Info eintragen', 'p', () => { neu = { art: 'wahl' }; zeichne(); document.querySelector('.neu button').focus(); }));
    d.append(r); return d;
  }
  const info = typ === 'Info', thema = typ === 'Thema', kopf = info ? 'Neue Info' : thema ? leitet() ? 'Neuer Punkt' : 'Punkt vorschlagen' : 'Neue Aufgabe';
  if (neu.typ !== typ || !neu.art) { const r = el('div', 'row'); r.append(knopf(kopf, thema ? 'p' : '', () => neuStart(typ))); d.append(r); return d; }
  d.classList.add('offen');
  if (neu.art === 'laeuft') { d.append('Einen Moment …'); return d; }
  if (neu.fehler) { const f = el('p', 'warnung', neu.fehler); f.setAttribute('role', 'alert'); d.append(f); }
  if (neu.art === 'da') {
    const b = el('p', '', info ? 'Die Info ist eingetragen. Danke!' : thema ? 'Dein Punkt ist eingetragen. Danke!' : neu.wer && neu.wer !== konto.name ? `Die Aufgabe für ${neu.wer} ist angelegt. Du findest sie unter „Aufgaben“.` : neu.wer === '' ? 'Die Aufgabe ist angelegt. Du findest sie unter „Aufgaben“.' : 'Die Aufgabe ist angelegt.');
    b.setAttribute('role', 'status'); d.append(b, knopf('Rückgängig', 'text', neuZurueck), knopf(info ? 'Noch eine Info' : thema ? 'Noch ein Punkt' : 'Noch eine Aufgabe', 'text', () => neuStart(typ))); return d;
  }
  d.append(el('h2', '', kopf));
  const feld = (name, e, k) => { const l = el('label', '', name); e.value = neu[k]; e.oninput = () => { neu[k] = e.value; }; l.append(e); d.append(l); return e; };
  const t = feld(info ? 'Was sollen alle wissen?' : thema ? 'Was möchtest du besprechen?' : 'Was ist zu tun?', el('textarea'), 'was'); t.rows = 2; t.maxLength = 255;
  if (info) t.placeholder = 'Zum Beispiel: Vereinsheim belegt';
  else if (thema) t.placeholder = 'Zum Beispiel: Neue Trikots für die Jugend';
  else { const s = el('select'); s.append(...['', ...personen].map(n => { const o = el('option', '', n || 'noch niemand'); o.value = n; return o; })); feld('Wer kümmert sich?', s, 'wer'); }
  if (!thema) {
    const i = el('input'); i.type = 'date'; feld(info ? 'An welchem Tag? (freiwillig)' : 'Bis wann? (freiwillig)', i, 'bis');
    if (info) { const j = el('input'); j.type = 'date'; feld('Letzter Tag, nur bei mehreren Tagen', j, 'ende'); j.min = neu.bis; i.onchange = () => { j.min = i.value; }; }
    else i.min = inBerlin(new Date());
  }
  if (thema && neu.platz) d.append(platzwahl(neu.platz, w => { neu.platz = w; }));
  const r = el('div', 'row'); r.append(knopf('Speichern', 'p', neuSpeichern), knopf('Abbrechen', '', () => { neu = {}; zeichne(); })); d.append(r);
  return d;
}

// Sitzung vorbereiten: Alle tragen Punkte ein (Typ „Thema“, Nummer mit „P-“). Die Leitung ordnet sie und gibt die Tagesordnung frei.
// Die freigegebene Tagesordnung steht als Text bei der Sitzung. Ein Punkt gilt als vergeben, wenn er dort als Zeile vorkommt.
// Aufbau wie in den bisherigen Einladungen: feste Punkte vorne, am Ende „Verschiedenes“ mit a, b, c.
const VORNE = ['Bericht und Informationen der 1. Vorsitzenden: Sport, Finanzen, Verwaltung', 'Berichte aus den Abteilungen: Fußball, Jugendfußball, Tennis, Breitensport'], LETZTER = 'Verschiedenes', DARUNTER = ['Offene Punkte aus Sitzungsprotokollen'];
let vorb = {}, plan = { folge: [], wohin: {} }; // wohin: 'klein' = unter Verschiedenes, 'spaeter' = nicht in dieser Sitzung
// „Unter Punkt 1“ und „Unter Punkt 2“ stehen beim Eintrag selbst (Zeile im Kommentar), damit es auf jedem Gerät gilt.
const PLATZ = { vorne: 'Platz: Punkt 1', abteilung: 'Platz: Punkt 2' }, PLAETZE = [['vorne', 'Unter Punkt 1 (1. Vorsitzende)'], ['abteilung', 'Unter Punkt 2 (Abteilung)'], ['gross', 'Eigener Tagesordnungspunkt'], ['klein', 'Unter „Verschiedenes“'], ['spaeter', 'Erst in einer späteren Sitzung']];
const festerPlatz = p => Object.keys(PLATZ).find(k => p.kommentar.split(/\r?\n/).includes(PLATZ[k]));
try { plan = { ...plan, ...JSON.parse(speicher.lies('fsv-plan')) }; } catch {}
const leitet = () => konto.localAccountId === EINTRAG.leitung;
const topZeilen = s => (s?.ordnung ?? '').split(/\r?\n/).map(z => z.trim()).filter(Boolean);
const ohneNummer = z => z.replace(/^(\d+|[a-z]+)\. /, '');
// Ein neuer Punkt mit demselben Wortlaut wie in einer früheren Sitzung ist nicht vergeben, deshalb zählt das Datum mit.
const vergebenAn = p => (sitzungen ?? []).find(s => s.am >= p.seit && topZeilen(s).map(ohneNummer).includes(p.was.trim()));
const themen = () => punkte.filter(p => p.typ === 'Thema' && (!p.archiv || eben.has(p.nr)) && !vergebenAn(p)).sort((a, b) => {
  const i = x => { const n = plan.folge.indexOf(x.nr); return n < 0 ? 1e9 : n; };
  return i(a) - i(b) || +a.nr - +b.nr;
});
const merkePlan = () => speicher.setze('fsv-plan', JSON.stringify(plan));
const langesDatum = t => new Date(t + 'T12:00Z').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const wohin = p => plan.wohin[p.nr] === 'spaeter' ? 'spaeter' : festerPlatz(p) ?? plan.wohin[p.nr] ?? 'gross';
const gewaehlt = w => themen().filter(p => !p.archiv && wohin(p) === w);
const buchstabe = i => i < 26 ? String.fromCharCode(97 + i) : 'z' + buchstabe(i - 26);

function entwurf() {
  const gross = [...VORNE, ...gewaehlt('gross').map(p => p.was.trim()), LETZTER];
  const [eins, zwei, ...rest] = gross.map((z, i) => `${i + 1}. ${z}`), unter = (w, fest = []) => [...fest, ...gewaehlt(w).map(p => p.was.trim())].map((z, i) => `${buchstabe(i)}. ${z}`);
  return [eins, ...unter('vorne'), zwei, ...unter('abteilung'), ...rest, ...unter('klein', DARUNTER)];
}

// Die Leitung darf alles wählen, die anderen den Platz ihres Amts oder einen eigenen Punkt.
function platzwahl(wert, tun) {
  const l = el('label', '', 'Wohin damit?'), w = el('select');
  w.append(...PLAETZE.filter(([k]) => leitet() || ['gross', wert, ...meinePlaetze()].includes(k)).map(([k, n]) => { const x = el('option', '', n); x.value = k; return x; }));
  w.value = wert; w.onchange = () => tun(w.value); l.append(w); return l;
}

// Zeigt „1. …“ als Hauptpunkte und „a. …“ eingerückt darunter.
function ordnungsliste(zeilen) {
  const ol = el('ol');
  for (const z of zeilen) {
    if (/^\d/.test(z) || !ol.lastChild) { ol.append(el('li', '', ohneNummer(z))); continue; }
    let innen = ol.lastChild.querySelector('ol'); if (!innen) { innen = el('ol'); innen.type = 'a'; ol.lastChild.append(innen); }
    innen.append(el('li', '', ohneNummer(z)));
  }
  return ol;
}

// Unterschrift und Verteiler stehen als ein Eintrag (Typ „Einstellung“) in der Liste, nicht im öffentlichen Quelltext.
const briefEintrag = () => punkte.find(p => p.typ === 'Einstellung' && p.id === 'E-01');
function briefdaten() {
  const t = briefEintrag()?.kommentar ?? '', hol = n => new RegExp(`^${n}: *(.*)$`, 'm').exec(t)?.[1].trim() ?? '';
  return { unterschrift: hol('Unterschrift') || konto.name, verteiler: hol('Verteiler').split(',').map(n => n.trim()).filter(Boolean) };
}

function brief(s) {
  const wo = !s.ort ? '' : /^(Vereinsheim|Bürgerstüble)$/.test(s.ort) ? ' im ' + s.ort : ', ' + s.ort;
  const am = new Date(s.am + 'T12:00Z').toLocaleDateString('de-DE', { weekday: 'long', timeZone: 'UTC' }) + ', den ' + datum(s.am);
  return { titel: s.titel, termin: `${am}${s.zeit ? ' um ' + s.zeit + ' Uhr' : ''}${wo}`, briefdatum: datum(inBerlin(new Date())), top: topZeilen(s), ...briefdaten() };
}

function einladungstext(s) {
  const d = brief(s);
  return ['An alle Ausschussmitglieder', '', `Einladung zu unserer ${d.titel}:`, d.termin, '', 'Tagesordnungspunkte:', ...d.top.map(z => /^\d/.test(z) ? z : '   ' + z), '',
    'Bitte vollzählig und pünktlich erscheinen! Wer nicht kommen kann, bitte absagen!', '', 'Mit sportlichem Gruß', d.unterschrift].join('\n');
}

// Teilt die Datei oder legt sie bei den Downloads ab. true = abgelegt
async function gibDatei(blob, name, teilen) {
  if (teilen) { await navigator.share({ files: [new File([blob], name, { type: blob.type })] }); return false; }
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}

async function einladungAls(art, s, teilen) {
  try {
    const blob = await Einladung[art](brief(s)), name = `Einladung Ausschusssitzung ${datum(s.am)}.${art === 'pdf' ? 'pdf' : 'docx'}`;
    if (!await gibDatei(blob, name, teilen)) return;
    vorb = { gut: `„${name}“ ist gespeichert. Du findest die Datei bei deinen Downloads.` };
  } catch (e) { if (e.name === 'AbortError') return; vorb = { fehler: 'Die Einladung konnte nicht erstellt werden. Bitte versuche es noch einmal.' }; }
  zeichne();
}
const kannTeilen = (() => { try { return !!navigator.canShare?.({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] }); } catch { return false; } })();

async function speichereBrief() {
  const eingabe = vorb, sauber = t => t.replace(/\s+/g, ' ').trim();
  const text = `Unterschrift: ${sauber(vorb.unterschrift)}\nVerteiler: ${vorb.verteiler.split(/[\n,]/).map(sauber).filter(Boolean).join(', ')}`;
  vorb = { art: 'laeuft' }; zeichne();
  try {
    const da = briefEintrag();
    if (da) await schreibe(da, { field_9: text });
    else await graph(EINTRAG.liste + '/items', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { Title: 'Einladung: Unterschrift und Verteiler', field_1: 'Einstellung', field_2: 'E-01', field_9: text } }) });
    vorb = { gut: 'Unterschrift und Verteiler sind gespeichert.' }; await laden();
  } catch (e) { vorb = { ...eingabe, fehler: vorbFehler(e) }; zeichne(); }
}

function einladungsbereich(s) {
  const d = el('div');
  if (vorb.gut) { const g = el('p', 'box', vorb.gut); g.setAttribute('role', 'status'); d.append(g); }
  if (vorb.art === 'brief') {
    const feld = (name, e, k) => { const l = el('label', 'wohin', name); e.value = vorb[k]; e.oninput = () => { vorb[k] = e.value; }; l.append(e); d.append(l); };
    feld('Unterschrift', el('input'), 'unterschrift'); const t = el('textarea'); t.rows = 8; feld('Verteiler, ein Name je Zeile', t, 'verteiler');
    const r = el('div', 'row'); r.append(knopf('Speichern', 'p', speichereBrief), knopf('Abbrechen', '', () => { vorb = {}; zeichne(); })); d.append(r); return d;
  }
  const fehlt = [!s.zeit && 'die Uhrzeit', !s.ort && 'der Ort'].filter(Boolean);
  if (fehlt.length) d.append(el('p', 'warnung', `Es ${fehlt.length > 1 ? 'fehlen' : 'fehlt'} noch ${fehlt.join(' und ')}. Eintragen kannst du das auf der Startseite.`));
  const r = el('div', 'row');
  if (kannTeilen) r.append(knopf('Einladung teilen', 'p', () => einladungAls('pdf', s, true)));
  r.append(knopf('Als PDF speichern', kannTeilen ? '' : 'p', () => einladungAls('pdf', s)), knopf('Als Word speichern', '', () => einladungAls('word', s)));
  const u = el('div', 'links');
  u.append(knopf('Nur Text kopieren', 'text', async () => { try { await navigator.clipboard.writeText(einladungstext(s)); vorb = { gut: 'Der Text ist kopiert. Du kannst ihn jetzt einfügen.' }; } catch { vorb = { fehler: 'Das Kopieren hat nicht geklappt.' }; } zeichne(); }),
    knopf('Unterschrift und Verteiler ändern', 'text', () => { const b = briefdaten(); vorb = { art: 'brief', unterschrift: b.unterschrift, verteiler: b.verteiler.join('\n') }; zeichne(); }),
    knopf('Freigabe zurücknehmen', 'text', () => setzeOrdnung(s, [])));
  d.append(r, u); return d;
}

const vorbFehler = e => e.status === 412 ? 'Das wurde gerade von jemand anderem geändert. Bitte schau noch einmal.' : e.status === 403 || e.status === 404 ? 'Dein Konto darf hier nichts ändern. Bitte melde dich beim Vorstand Sport.' : 'Das hat nicht geklappt. Bitte versuche es noch einmal.';

async function setzeOrdnung(s, zeilen) {
  vorb = { art: 'laeuft' }; zeichne();
  try {
    await graph(`${EINTRAG.sitzungen}/items/${s.nr}/fields`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'If-Match': s.etag }, body: JSON.stringify({ Tagesordnung: zeilen.join('\n') || null }) });
    vorb = {}; await laden();
  } catch (e) { await laden().catch(() => {}); vorb = { fehler: vorbFehler(e) }; zeichne(); }
}

async function speichereThema(p) {
  const was = vorb.was.trim().replace(/\s*\n\s*/g, ' ');
  if (!was) { vorb.fehler = 'Bitte schreib kurz, worum es geht.'; zeichne(); return; }
  const eingabe = vorb; vorb = { art: 'laeuft' }; zeichne();
  const w = eingabe.wohin, fest = PLATZ[w], neuerPlatz = w && w !== 'spaeter' && fest !== PLATZ[festerPlatz(p)];
  const aendern = { ...(was !== p.was ? { Title: was } : {}), ...(neuerPlatz ? { field_9: [...p.kommentar.split(/\r?\n/).filter(z => z && !Object.values(PLATZ).includes(z)), ...(fest ? [fest] : [])].join('\n') } : {}) };
  try {
    if (Object.keys(aendern).length) await schreibe(p, aendern);
    if (w) { if (fest) delete plan.wohin[p.nr]; else plan.wohin[p.nr] = w; merkePlan(); }
    vorb = {}; await laden(); zuPunkt(p);
  } catch (e) { vorb = { ...eingabe, fehler: vorbFehler(e) }; if (e.status === 412) { vorb = { fehler: vorbFehler(e) }; await laden().catch(() => {}); } zeichne(); }
}

function schiebe(p, um) {
  const w = wohin(p), f = gewaehlt(w).map(x => x.nr), i = f.indexOf(p.nr); [f[i], f[i + um]] = [f[i + um], f[i]];
  plan.folge = [...f, ...themen().map(x => x.nr).filter(n => !f.includes(n))]; merkePlan(); zeichne();
  const li = document.querySelector(`[data-nr="${p.nr}"]`), b = li?.querySelectorAll('.pfeil'); [...(b ?? [])].sort((x, y) => (x.dataset.um == um ? 0 : 1) - (y.dataset.um == um ? 0 : 1)).find(x => !x.disabled)?.focus();
}

const gehe = k => { zeige(k); scrollTo(0, 0); };
const zuPunkt = p => document.querySelector(`[data-nr="${p.nr}"]`)?.scrollIntoView({ block: 'center' });
const vonWem = p => el('div', 'm', `von ${p.wer || 'unbekannt'}${festerPlatz(p) && !leitet() ? ` · unter ${PLATZ[festerPlatz(p)].slice(7)}` : ''}`);
const darfThema = p => leitet() || p.wer === konto.name;

function themenzeile(p, stelle, anzahl) {
  const li = el('li', 'thema'), r = el('div', 'links'); li.dataset.nr = p.nr; li.append(el('div', 'w', p.was), vonWem(p));
  if (eben.has(p.nr)) { li.append(archivknopf(p, 'Entfernen', 'Der Punkt ist entfernt und liegt im Archiv.')); return li; }
  if (stelle != null && anzahl > 1) for (const [um, z, n] of [[-1, '↑', 'nach oben'], [1, '↓', 'nach unten']]) {
    const b = knopf(z, 'pfeil', () => schiebe(p, um)); b.dataset.um = um; b.disabled = stelle + um < 0 || stelle + um >= anzahl; b.setAttribute('aria-label', `„${p.was}“ ${n}`); r.append(b);
  }
  if (darfThema(p)) { const b = knopf('Bearbeiten', 'text', () => { vorb = { art: 'aendern', nr: p.nr, was: p.was }; zeichne(); scrollTo(0, 0); }); b.setAttribute('aria-label', `„${p.was}“ bearbeiten`); r.append(b); }
  if (r.childNodes.length) li.append(r);
  return li;
}

const themenListe = zeilen => { const u = el('ul'); u.append(...zeilen); return u; };
function vorbMeldung() { // Fehler oder „Einen Moment …“, beides oben auf der Seite
  if (vorb.art === 'laeuft') return [el('div', 'box', 'Einen Moment …')];
  if (!vorb.fehler) return [];
  const f = el('p', 'warnung', vorb.fehler); f.setAttribute('role', 'alert'); return [f];
}

// Eigene Seite für einen einzelnen Punkt
function punktseite(p, fertig) {
  const zurueck = () => { vorb = {}; zeichne(); zuPunkt(p); }, f = el('section', 'neu offen');
  const l = el('label', '', 'Worum geht es?'), t = el('textarea'); t.rows = 3; t.maxLength = 255; t.value = vorb.was; t.oninput = () => { vorb.was = t.value; }; l.append(t); f.append(l);
  if (!fertig && (leitet() || meinePlaetze().length || festerPlatz(p))) {
    f.append(platzwahl(vorb.wohin ??= wohin(p), w => { vorb.wohin = w; }));
  }
  const r = el('div', 'row'); r.append(knopf('Speichern', 'p', () => speichereThema(p)), knopf('Abbrechen', '', zurueck)); f.append(r);
  return [knopf('Zurück', 'text', zurueck), el('h2', 'gross', 'Punkt bearbeiten'), vonWem(p), ...vorbMeldung(), f, knopf('Punkt entfernen', 'text', () => { vorb = {}; archiviere(p.nr, true); zuPunkt(p); })];
}

// Eigene Seite zum Ordnen und Bearbeiten, damit „Sitzung vorbereiten“ kurz bleibt
function punkteseite() {
  const s = sitzungen && naechste(), alle = themen(), fertig = !!topZeilen(s).length, dieser = vorb.art === 'aendern' && alle.find(p => p.nr === vorb.nr);
  if (dieser) return punktseite(dieser, fertig);
  const aus = [knopf('Zurück', 'text', () => gehe('sitzung')), el('h2', 'gross', 'Punkte bearbeiten'), ...vorbMeldung()];
  if (vorb.art === 'laeuft') return aus;
  if (!alle.length) aus.push(el('p', '', fertig ? 'Alle Punkte stehen auf der Tagesordnung.' : 'Noch hat niemand einen Punkt eingetragen.'));
  else if (leitet() && !fertig) for (const [w, n] of [['vorne', 'Unter Punkt 1'], ['abteilung', 'Unter Punkt 2'], ['gross', 'Eigene Tagesordnungspunkte'], ['klein', 'Unter „Verschiedenes“'], ['spaeter', 'Für später']]) {
    const teil = alle.filter(p => wohin(p) === w), echte = gewaehlt(w); if (!teil.length) continue;
    aus.push(el('h2', '', n), themenListe(teil.map(p => { const i = echte.indexOf(p); return themenzeile(p, i < 0 || w === 'spaeter' ? null : i, echte.length); })));
  } else aus.push(...(fertig ? [el('p', 'm', 'Diese Punkte stehen noch nicht auf der Tagesordnung.')] : []), themenListe(alle.map(p => themenzeile(p))));
  return aus;
}

function vorbereiten() {
  const s = sitzungen && naechste(), aus = [el('h2', 'gross', topZeilen(s).length || !leitet() ? 'Nächste Sitzung' : 'Sitzung vorbereiten')];
  aus.push(el('p', '', s ? [langesDatum(s.am), s.zeit && s.zeit + '\u00a0Uhr', s.ort].filter(Boolean).join(' · ') : 'Keine Sitzung geplant. Punkte kannst du trotzdem schon sammeln.'));
  if (s && plan.sitzung !== s.nr) { // Neue Sitzung: Was zurückgestellt war, ist wieder dabei.
    if (plan.sitzung) plan.wohin = Object.fromEntries(Object.entries(plan.wohin).filter(([, w]) => w !== 'spaeter'));
    plan.sitzung = s.nr; merkePlan();
  }
  aus.push(...vorbMeldung());
  if (vorb.art === 'laeuft') return aus;
  const fertig = !!topZeilen(s).length, alle = themen().filter(p => !p.archiv), bearbeiten = n => knopf(n, '', () => gehe('punkte'));
  if (fertig) {
    const k = el('section', 'ordnung'); k.append(el('h2', '', 'Tagesordnung'), ordnungsliste(topZeilen(s)));
    if (leitet()) k.append(einladungsbereich(s));
    aus.push(k, neubereich('Thema'));
    if (alle.length) { const r = el('div', 'row'); r.append(bearbeiten(`Noch nicht auf der Tagesordnung (${alle.length})`)); aus.push(r); }
    return aus;
  }
  aus.push(el('p', 'm', leitet() ? 'Sammle und ordne die Punkte. Gib danach die Tagesordnung frei.' : 'Was sollen wir besprechen? Trag deine Punkte ein. Daraus entsteht die Tagesordnung.'), neubereich('Thema'));
  if (leitet()) {
    const k = el('section', 'ordnung'), zeilen = entwurf(), r = el('div', 'row'), spaeter = gewaehlt('spaeter').length;
    k.append(el('h2', '', 'So sieht die Tagesordnung aus'), ordnungsliste(zeilen));
    if (!alle.length) k.append(el('p', 'm', 'Noch hat niemand einen Punkt eingetragen.'));
    if (spaeter) k.append(el('p', 'm', `Für später zurückgestellt: ${spaeter} ${spaeter === 1 ? 'Punkt' : 'Punkte'}`));
    if (alle.length) r.append(bearbeiten('Punkte bearbeiten'));
    if (s) r.append(knopf('Tagesordnung freigeben', 'p', () => setzeOrdnung(s, zeilen))); else k.append(el('p', '', 'Zum Freigeben fehlt noch der Termin. Trag ihn auf der Startseite ein.'));
    if (r.childNodes.length) k.append(r);
    aus.push(k);
  } else if (alle.length) {
    aus.push(el('h2', '', 'Eingereichte Punkte'), themenListe(alle.map(p => { const li = el('li', 'thema'); li.append(el('div', 'w', p.was), vonWem(p)); return li; })));
    if (alle.some(darfThema)) { const r = el('div', 'row'); r.append(bearbeiten('Meine Punkte bearbeiten')); aus.push(r); }
  } else aus.push(el('p', '', 'Noch hat niemand einen Punkt eingetragen.'));
  return aus;
}

const erledigtesThema = p => p.typ === 'Thema' && (vergebenAn(p)?.am ?? '9') < inBerlin(new Date());
function altesThema(p) { const li = el('li', 'thema'), s = vergebenAn(p); li.append(el('div', 'w', p.was), el('div', 'm', `von ${p.wer || 'unbekannt'}${s ? ' · Sitzung am ' + datum(s.am) : ''}`)); if (!s || eben.has(p.nr)) li.append(archivknopf(p)); return li; }

function ueberblick(alle) {
  const spaet = alle.filter(vorbei).length, hilfe = alle.filter(brauchtHilfe).length;
  const d = el('section', 'ueberblick');
  d.append(el('h2', '', 'Überblick für dich'), el('p', '', spaet || hilfe ? [spaet && `${spaet} überfällig`, hilfe && `${hilfe} ${hilfe === 1 ? 'braucht' : 'brauchen'} Hilfe`].filter(Boolean).join(' · ') : 'Nichts ist überfällig, niemand braucht Hilfe.'), knopf('Alle Aufgaben ansehen', 'text', () => { zeige('alle'); scrollTo(0, 0); }));
  const w = wahlenFaellig().length;
  if (w) d.append(el('p', '', `Generalversammlung ${wahljahr()}: ${w === 1 ? 'eine Wahl' : w + ' Wahlen'}`), knopf('Wahlen ansehen', 'text', () => { zeige('aemter'); scrollTo(0, 0); }));
  return d;
}

// Ein Tag ganz ausgeschrieben, mehrere kurz: „Fr., 15. bis So., 17. Januar 2027“
function tage(von, bis) {
  if (!von) return langesDatum(bis);
  const teil = (t, o) => new Date(t + 'T12:00Z').toLocaleDateString('de-DE', { timeZone: 'UTC', ...o }), wt = t => teil(t, { weekday: 'short' }).replace('.', '') + '., ';
  return `${wt(von)}${+von.slice(8)}.${von.slice(0, 7) === bis.slice(0, 7) ? '' : ' ' + teil(von, { month: 'long' })}${von.slice(0, 4) === bis.slice(0, 4) ? '' : ' ' + von.slice(0, 4)} bis ${wt(bis)}${teil(bis, { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

function infozeile(p, kurz) {
  const li = el('li', 'info'); li.append(el('div', 'w', p.was));
  const von = infoVon(p), m = el('div', 'm');
  if (p.bis) m.append(el('span', 'bis', tage(p.von, p.bis)));
  if (von) m.append(el('span', '', 'von ' + von));
  if (m.childNodes.length) li.append(m);
  if (kurz) return li;
  // Hinweise und Formular über die ganze Breite, „Bearbeiten“ und „Archivieren“ nebeneinander darunter.
  const r = el('div', 'nebeneinander'), teile = [!p.archiv && infobereich(p), meldungen.get(p.nr)?.art !== 'aendern' && (p.archiv || !vorbei(p) || eben.has(p.nr)) && archivknopf(p)];
  for (const t of teile.filter(Boolean)) if (t.className) li.append(t); else for (const x of [...t.children]) (x.matches('button') ? r : li).append(x);
  if (r.childNodes.length) li.append(r);
  return li;
}

function erledigte(liste) {
  const d = el('details'), offenBar = liste.filter(p => !p.archiv);
  d.open = erledigteAuf; d.ontoggle = () => { erledigteAuf = d.open; };
  d.append(el('summary', '', `Erledigt (${offenBar.length})`));
  const b = el('div', 'box');
  if (sammel.art === 'laeuft') b.append('Wird archiviert: ' + sammel.text);
  else if (sammel.art === 'frage') {
    b.append(`${offenBar.length} erledigte Aufgaben ins Archiv legen?`);
    const r = el('div', 'row'); r.append(knopf('Ja, archivieren', 'p', () => archiviereViele(offenBar.map(p => p.nr), true)), knopf('Abbrechen', '', () => { sammel = {}; zeichne(); })); b.append(r);
  } else if (sammel.art === 'da') {
    b.setAttribute('role', 'status');
    b.append(sammel.wert ? `${sammel.gut.length} Aufgaben liegen jetzt im Archiv.` : `${sammel.gut.length} Aufgaben sind wieder da.`, sammel.fehler ? ` ${sammel.fehler} haben nicht geklappt.` : '');
    if (sammel.wert && sammel.gut.length) b.append(knopf('Rückgängig', 'text', () => archiviereViele(sammel.gut, false)));
  } else if (offenBar.length > 1) b.append(knopf('Alle erledigten archivieren', 'text', () => { sammel = { art: 'frage' }; zeichne(); }));
  if (b.childNodes.length) d.append(b);
  d.append(aufgabenliste(liste));
  return d;
}


function fehlertext(e) {
  if (e.status === 412 || e.status === 409) return 'Die Aufgabe wurde gerade von jemand anderem geändert. Deine Meldung ist nicht angekommen. Bitte versuche es noch einmal.';
  if (e.status === 403 || e.status === 404) return 'Dein Konto darf hier nichts eintragen. Deine Meldung ist nicht angekommen. Bitte melde dich beim Vorstand Sport.';
  return 'Das hat nicht geklappt. Deine Meldung ist nicht angekommen. Bitte prüfe dein Internet.';
}

function meldebereich(p) {
  const m = meldungen.get(p.nr);
  if (m?.art === 'laeuft') return el('div', 'box', 'Wird eingetragen …');
  if (m?.art === 'aendern') return aufgabenform(p);
  if (m?.art === 'da' && !m.satz) { const tor = m.was === 'Erledigt', b = el('div', tor ? 'box tor' : 'box'); if (tor) b.append(el('strong', '', 'Tor!')); b.append(`„${m.was}“ ist eingetragen. Danke!`, knopf('Rückgängig', 'text', () => zurueck(p.nr))); return b; }
  const d = el('div');
  if (m?.satz) { const b = el('div', 'box', m.satz); b.setAttribute('role', 'status'); b.append(knopf('Rückgängig', 'text', () => zurueck(p.nr))); d.append(b); if (!darfAufgabe(p)) return d; }
  if (m?.art === 'fehler') { const b = el('div', 'box', m.text); b.setAttribute('role', 'alert'); if (m.noch) b.append(knopf('Noch einmal versuchen', 'text', m.noch)); d.append(b); }
  if (m?.art === 'hilfe') {
    const f = el('div', 'box'), l = el('label', '', 'Wobei brauchst du Hilfe? (freiwillig)'), t = el('textarea');
    t.rows = 3; t.maxLength = 500; t.value = m.text ?? ''; t.oninput = () => { m.text = t.value; }; l.append(t); f.append(l);
    const r = el('div', 'row'); r.append(knopf('Absenden', 'p', () => melde(p.nr, 'Brauche Hilfe', t.value.trim())), knopf('Abbrechen', '', () => { meldungen.delete(p.nr); zeichne(); }));
    f.append(r); d.append(f); return d;
  }
  const r = el('div', 'row');
  r.append(knopf('Erledigt', 'p', () => melde(p.nr, 'Erledigt')));
  if (p.wer === konto.name && p.status !== 'in Arbeit') r.append(knopf('Bin dran', '', () => melde(p.nr, 'Bin dran')));
  if (p.wer === konto.name) r.append(knopf('Brauche Hilfe', '', () => { meldungen.set(p.nr, { art: 'hilfe' }); zeichne(); document.querySelector('textarea')?.focus(); }));
  d.append(r, bearbeitenKnopf(p)); return d;
}

// Große Karte für „Meine Aufgaben“ auf der Startseite. Die kurze Liste steht in aufgaben.js.
function zeile(p) {
  const li = el('li', 'aufgabe'), m = el('div', 'm'); li.append(el('div', 'w', p.was));
  if (!istOffen(p)) m.append(p.status);
  else if (!p.bis) m.append(el('span', 'bis', 'ohne Datum'));
  else if (vorbei(p)) m.append(el('span', 'late', 'Überfällig seit ' + datum(p.bis)));
  else m.append(el('span', 'bis', 'Bis ' + datum(p.bis)));
  if (istOffen(p) && p.status !== 'offen') m.append(' · ' + p.status);
  li.append(m);
  if (p.kommentar) li.append(el('div', 'm notiz', p.kommentar));
  li.append(meldebereich(p));
  return li;
}

// Die Zurück-Taste am Handy führt eine Seite zurück, statt die App zu schließen. pfad = die Seiten im Verlauf.
const pfad = ['start'], EBENE = { start: 0, archiv: 2, punkte: 2, umfrage: 2, anwesenheit: 3, protokoll: 2, einstellungen: 4 }, ebene = k => EBENE[k] ?? 1;
let springt = false; // history.go wirkt erst kurz danach. Bis dahin ruht der Verlauf, sonst landet man außerhalb der App.
function merkeSeite(k) {
  if (springt) return;
  const da = pfad.lastIndexOf(k), n = pfad.length - 1;
  if (da === n) return;
  if (da >= 0) { pfad.length = da + 1; springt = true; history.go(da - n); return; }
  if (ebene(k) > ebene(pfad[n])) { pfad.push(k); history.pushState({ n: n + 1 }, ''); } else pfad[n] = k;
}
addEventListener('popstate', e => {
  const n = e.state?.n ?? 0; if (!geladen || n >= pfad.length) return;
  pfad.length = n + 1;
  if (springt) { springt = false; merkeSeite(tab); return; }
  if (pfad[n] !== tab) { zeige(pfad[n]); scrollTo(0, 0); }
});

// Angefangene Texte bleiben beim Wechsel des Reiters erhalten und stehen beim Zurückkommen wieder da.
const angefangen = new Map(), NEUES = { sitzung: ['Thema'], alle: ['Aufgabe'], infos: ['Info'], start: ['Aufgabe', 'Info'] };
const legeNeuWeg = () => { if (neu.art === 'eingabe' && neu.was.trim()) angefangen.set(neu.typ, { ...neu, fehler: '' }); };
function holeNeu() { const t = NEUES[tab]?.find(x => angefangen.has(x)), n = angefangen.get(t); angefangen.delete(t); return n ?? {}; }

function zeige(k) {
  merkeSeite(k); legeNeuWeg(); tab = k; if (!['laeuft', 'eingabe'].includes(termin.art) && !termin.weg) termin = {}; eben.clear(); if (!['laeuft', 'aendern', 'brief'].includes(vorb.art)) vorb = {}; if (sammel.art !== 'laeuft') sammel = {};
  if (neu.art !== 'laeuft') neu = holeNeu();
  if (!['laeuft', 'neu', 'termine', 'antwort'].includes(umf.art)) umf = {}; if (anw.art !== 'laeuft') anw = {}; if (!['laeuft', 'form'].includes(amt.art)) amt = {}; if (prot.art !== 'laeuft') prot = {};
  zeichne();
}

const stand = () => el('p', 'm', 'Stand: ' + geladen.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) + ' Uhr');

function zeichne() {
  const offen = istOffen;
  const nachDatum = (a, b) => (a.bis || '9').localeCompare(b.bis || '9');
  const nachSeit = (a, b) => b.seit.localeCompare(a.seit), da = p => !p.archiv || eben.has(p.nr);
  const alle = punkte.filter(p => offen(p) && da(p)).sort(nachDatum), meine = alle.filter(p => p.wer === konto.name && !p.archiv);
  // Eben Erledigtes bleibt sichtbar, bis die Seite neu geöffnet wird, damit man es zurücknehmen kann.
  const gezeigt = punkte.filter(p => (p.wer === konto.name || meldungen.get(p.nr)?.eigen) && p.typ === 'Aufgabe' && !p.archiv && (offen(p) || meldungen.has(p.nr))).sort(nachDatum);
  // Die Begrüßung steht nur auf der Startseite, sonst nennt der kleine Kopf den Bereich.
  $('hi').textContent = { start: 'Hallo ' + konto.name.split(' ')[0], alle: 'Aufgaben', aemter: 'Ausschuss', infos: 'Infos', archiv: 'Archiv', einstellungen: 'Einstellungen' }[tab] ?? 'Sitzung';
  $('sub').replaceChildren(...(meine.length ? [el('b', '', meine.length), meine.length === 1 ? ' offene Aufgabe' : ' offene Aufgaben'] : ['Bei dir ist nichts offen. Danke!']));
  $('nav').replaceChildren(...[['start', 'Start'], ['sitzung', 'Sitzung'], ['alle', 'Aufgaben'], ['aemter', 'Ausschuss'], ['infos', 'Infos']].map(([k, n]) => { const b = knopf(n, '', () => zeige(k)); b.setAttribute('aria-pressed', k === (['punkte', 'umfrage', 'anwesenheit', 'protokoll'].includes(tab) ? 'sitzung' : tab)); return b; }));
  document.body.dataset.seite = { alle: 'aufgaben', archiv: 'aufgaben', punkte: 'sitzung', umfrage: 'sitzung', anwesenheit: 'sitzung', protokoll: 'sitzung' }[tab] ?? tab;
  $('mehr').replaceChildren(...(tab === 'einstellungen' ? [] : [knopf('Einstellungen', '', () => gehe('einstellungen'))]));
  const infos = punkte.filter(p => istInfo(p) && da(p) && (!vorbei(p) || eben.has(p.nr) || meldungen.has(p.nr))).sort((a, b) => (a.von || a.bis || '9').localeCompare(b.von || b.bis || '9') || nachSeit(a, b));
  if (tab === 'start') {
    const abstimmen = offeneUmfrage() && !meineAntwort(offeneUmfrage());
    const liste = (titel, zeilen) => { const u = el('ul'); u.append(...zeilen); return [el('h2', '', titel), u]; };
    $('app').replaceChildren(
      // Wer noch nicht abgestimmt hat, sieht die Umfrage ganz oben.
      ...(abstimmen ? [umfragekarte()] : []),
      ...(sitzungen ? [terminkarte()] : []),
      ...(offeneUmfrage() && !abstimmen ? [umfragekarte()] : []),
      ...(konto.localAccountId === EINTRAG.leitung ? [ueberblick(alle.filter(p => !p.archiv))] : []),
      ...(gezeigt.length ? liste('Meine Aufgaben', gezeigt.map(zeile)) : []),
      ...(infos.length ? liste('Aktuelle Infos', infos.slice(0, 3).map(p => infozeile(p, true))) : []),
      ...(infos.length > 3 ? [knopf(`Alle ${infos.length} Infos ansehen`, 'text', () => { zeige('infos'); scrollTo(0, 0); })] : []),
      neubereich(), stand());
    return;
  }
  const seite = { sitzung: sitzungsreiter, punkte: punkteseite, umfrage: umfrageseite, anwesenheit: anwesenheitsseite, aemter: aemterseite, protokoll: protokollseite, einstellungen: einstellungsseite }[tab];
  if (seite) { $('app').replaceChildren(...seite(), stand()); return; }
  if (tab === 'alle') {
    const eigene = p => offen(p) || meldungen.has(p.nr); // eben Erledigtes bleibt für „Rückgängig“ stehen
    const auf = punkte.filter(p => p.typ === 'Aufgabe' && da(p));
    $('app').replaceChildren(...aufgabenseite(auf.filter(eigene).sort(nachDatum), auf.filter(p => !eigene(p)).sort(nachSeit)), stand()); return;
  }
  const ul = el('ul'), mehr = [];
  if (tab === 'infos') {
    ul.append(...infos.map(p => infozeile(p)));
    if (!ul.children.length) mehr.push(el('p', '', 'Gerade gibt es keine Infos.'));
  } else if (tab === 'archiv') {
    mehr.push(knopf('Zurück', 'text', () => gehe(pfad.at(-2) ?? 'alle')));
    const drin = punkte.filter(p => (['Aufgabe', 'Thema'].includes(p.typ) || istInfo(p)) && (p.archiv || eben.has(p.nr) || (istInfo(p) && vorbei(p)) || erledigtesThema(p))).sort(nachSeit);
    for (const [t, n] of [['Aufgabe', 'Aufgaben'], ['Info', 'Infos'], ['Thema', 'Punkte für Sitzungen']]) {
      const teil = drin.filter(p => p.typ === t); if (!teil.length) continue;
      if (t === 'Aufgabe') { mehr.push(el('h2', '', n), aufgabenliste(teil)); continue; }
      const u = el('ul'); u.append(...teil.map(t === 'Info' ? p => infozeile(p) : altesThema)); mehr.push(el('h2', '', n), u);
    }
    if (!drin.length) mehr.push(el('p', '', 'Das Archiv ist leer.'));
  }
  $('app').replaceChildren(...(tab === 'infos' ? [neubereich('Info')] : []), ...(ul.children.length ? [ul] : []), ...mehr, ...(tab === 'infos' ? [knopf('Archiv ansehen', 'text', () => gehe('archiv'))] : []), stand());
}

function hinweis(text, knopfText, tun) {
  $('sub').textContent = text; $('nav').replaceChildren();
  const r = el('div', 'row'); if (knopfText) r.append(knopf(knopfText, 'p', tun)); $('app').replaceChildren(r);
}

const ladeOderSage = () => laden().catch(e => {
  if (geladen) return; // der alte Stand bleibt mit Uhrzeit stehen
  hinweis(e.status === 403 || e.status === 404 ? 'Dein Konto hat noch keinen Zugriff auf die Aufgaben. Bitte melde dich beim Vorstand Sport.' : 'Die Aufgaben konnten nicht geladen werden. Bitte prüfe dein Internet.', 'Noch einmal versuchen', ladeOderSage);
});

// Erinnerungen: Das Gerät meldet sich beim Browser an, die Anmeldung steht in der Liste „FSV Push“.
const pushGeht = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let geraete = null, push = {};

const holeGeraete = async () => (await holeAlle(`${EINTRAG.geraete}/items?$expand=fields($select=Title,Endpunkt)&$top=500`)).map(i => ({ nr: i.id, wer: i.fields.Title, ziel: i.fields.Endpunkt }));
const abo = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();

async function trageEin(a) {
  const j = a.toJSON(), felder = { Title: konto.name, Endpunkt: a.endpoint, P256dh: j.keys.p256dh, Auth: j.keys.auth }, da = geraete.find(g => g.ziel === a.endpoint);
  const senden = (url, method, body) => graph(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const alt = geraete.find(g => g.ziel === speicher.lies('fsv-push') && g.ziel !== a.endpoint); // die abgelaufene Anmeldung dieses Geräts
  if (alt) await graph(`${EINTRAG.geraete}/items/${alt.nr}`, { method: 'DELETE' }).catch(() => {});
  if (!da) await senden(`${EINTRAG.geraete}/items`, 'POST', { fields: felder });
  else if (da.wer !== konto.name) await senden(`${EINTRAG.geraete}/items/${da.nr}/fields`, 'PATCH', felder);
  speicher.setze('fsv-push', a.endpoint);
}

const meldeAn = async () => {
  await navigator.serviceWorker.register('sw.js');
  const reg = await navigator.serviceWorker.ready;
  return await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: EINTRAG.pushSchluessel });
};

async function pushAn() {
  push = { art: 'laeuft' }; zeichnePush();
  try {
    // Die Erlaubnis muss direkt nach dem Tippen erfragt werden, sonst zeigt das iPhone die Frage nicht.
    if (await Notification.requestPermission() !== 'granted') { push = {}; zeichnePush(); return; }
    await trageEin(await meldeAn());
    geraete = await holeGeraete(); push = { an: true };
  } catch { push = { fehler: 'Das hat nicht geklappt. Bitte versuche es noch einmal.' }; }
  zeichnePush();
}

async function pushAus() {
  push = { an: true, art: 'laeuft' }; zeichnePush();
  try {
    geraete = await holeGeraete();
    const a = await abo(), da = geraete.find(g => g.ziel === a?.endpoint);
    if (da) await graph(`${EINTRAG.geraete}/items/${da.nr}`, { method: 'DELETE' });
    speicher.setze('fsv-push', 'aus'); await a?.unsubscribe(); geraete = await holeGeraete(); push = {};
  } catch { push = { an: true, fehler: 'Das hat nicht geklappt. Bitte versuche es noch einmal.' }; }
  zeichnePush();
}

function zeichnePush() {
  const d = $('push'); d.replaceChildren(); d.className = push.an ? 'an' : ''; // Eingeschaltet steht es nur noch in den Einstellungen.
  if (!geraete) return;
  if (push.art === 'laeuft') { d.append(el('p', '', 'Einen Moment …')); return; }
  if (push.fehler) { const f = el('p', '', push.fehler); f.setAttribute('role', 'alert'); d.append(f); }
  if (push.an) d.append(el('p', '', 'Erinnerungen sind auf diesem Gerät eingeschaltet.'), knopf('Erinnerungen ausschalten', '', pushAus));
  else if (Notification.permission === 'denied') d.append(el('p', '', 'Mitteilungen sind auf diesem Gerät gesperrt. Du kannst sie in den Einstellungen für diese App erlauben.'));
  else d.append(el('p', '', 'Lass dich sieben Tage vor einer Sitzung oder Fälligkeit erinnern.'), knopf('Erinnerungen einschalten', '', pushAn));
}

async function pushStart() {
  if (!pushGeht) return;
  try {
    geraete = await holeGeraete();
    // Verliert das Gerät seine Anmeldung, holt die App sie beim nächsten Öffnen selbst wieder.
    const a = Notification.permission === 'granted' ? speicher.lies('fsv-push') === 'aus' ? await abo() : await meldeAn() : null;
    if (a) { await trageEin(a); push = { an: true }; }
  } catch { if (!geraete) return; }
  zeichnePush();
}

// Als App auf das Gerät holen: Chrome und Edge melden sich selbst, auf dem iPhone geht es nur von Hand.
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  $('holen').replaceChildren(knopf('Als App installieren', '', () => { $('holen').replaceChildren(); e.prompt(); }));
});
if (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone) $('holen').textContent = 'Als App aufs iPhone: Tippe auf „Teilen“ und dann auf „Zum Home-Bildschirm“.';

async function start() {
  // Persönlicher Link: …/konto/#mail=vorname@verein.de trägt nur die Adresse schon ein.
  const m = /^#mail=([^&]+)$/.exec(location.hash);
  if (m) { speicher.setze('fsv-mail', decodeURIComponent(m[1])); history.replaceState(null, '', location.pathname); }
  msalApp = new msal.PublicClientApplication({
    auth: { clientId: EINTRAG.clientId, authority: 'https://login.microsoftonline.com/' + EINTRAG.mandant, redirectUri: location.origin + location.pathname },
    cache: { cacheLocation: 'localStorage' },
  });
  await msalApp.initialize();
  const antwort = await msalApp.handleRedirectPromise();
  const mail = speicher.lies('fsv-mail'), konten = msalApp.getAllAccounts();
  konto = antwort?.account ?? (mail ? konten.find(k => k.username.toLowerCase() === mail.toLowerCase()) : konten[0]);
  if (!konto) { hinweis('Bitte melde dich einmal mit deinem Vereinskonto an.', 'Anmelden', () => msalApp.loginRedirect({ scopes: RECHTE, ...(mail ? { loginHint: mail } : {}) })); return; }
  speicher.setze('fsv-mail', konto.username);
  history.replaceState({ n: 0 }, '');
  await ladeOderSage();
  pushStart();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !termin.art && !sammel.art && !neu.art && !vorb.art && !umf.art && !anw.art && !amt.art && !prot.nr && ![...eben.values(), ...meldungen.values()].some(x => ['laeuft', 'hilfe', 'aendern'].includes(x.art))) ladeOderSage(); });
}
start().catch(() => hinweis('Die Anmeldung hat nicht geklappt. Bitte versuche es noch einmal.', 'Noch einmal versuchen', () => location.reload()));
