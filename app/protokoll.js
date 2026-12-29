// Protokoll einer Sitzung: Wer das Amt „Protokollführung“ hat oder die App leitet, schreibt es nach der Tagesordnung.
// Ein Eintrag „Protokoll“ (PR-S-25) je Sitzung, der Inhalt steht als JSON im Kommentar:
// { fertig, fuehrung, beginn, ende, punkte: [{ t: Titel, u: Unterpunkt, n: Notiz, e: [{ a: 'A' Aufgabe | 'B' Beschluss, t, wer, bis, ja, nein, enth, nr }] }] }
// Erst beim Fertigstellen entstehen daraus Aufgaben und Beschlüsse in der Liste. nr ist dann ihre Nummer dort.
let prot = {}, protZuletzt = null; // protZuletzt: für die Zurück-Taste, wenn die Seite ohne Auswahl wieder erscheint
const darfProtokoll = () => leitet() || hatAmt('Protokoll');
const protEintrag = s => punkte.find(p => p.typ === 'Protokoll' && p.id === 'PR-' + s.id);
const protDaten = p => { try { const d = JSON.parse(p.kommentar); return Array.isArray(d.punkte) ? d : null; } catch { return null; } };
const protFertig = s => { const p = protEintrag(s); return !!p && !!protDaten(p)?.fertig; };
const protSitzung = () => sitzungen?.find(x => x.nr === prot.nr);
const vergangene = () => sitzungen.filter(x => x.gremium === 'Ausschuss' && x.am <= inBerlin(new Date())).sort((a, b) => b.am.localeCompare(a.am));

function neuesProtokoll(s) {
  const zeilen = topZeilen(s).length ? topZeilen(s) : [...VORNE.map((z, i) => `${i + 1}. ${z}`), `${VORNE.length + 1}. ${LETZTER}`, ...DARUNTER.map(z => 'a. ' + z)];
  return { fertig: false, fuehrung: konto.name, beginn: s.zeit, ende: '', punkte: zeilen.map(z => ({ t: ohneNummer(z), u: !/^\d/.test(z), n: '', e: [] })) };
}

// Jeder Tastendruck wird auf dem Gerät gesichert, damit bei einem Abbruch nichts verloren geht.
const protSchluessel = s => 'fsv-protokoll-' + s.id;
const merkeProtokoll = () => { prot.offen = true; speicher.setze(protSchluessel(protSitzung()), JSON.stringify({ etag: prot.etag, d: prot.d })); };
const vergissEntwurf = s => { try { localStorage.removeItem(protSchluessel(s)); } catch {} };

function protStand(s) {
  const p = protEintrag(s), etag = p?.etag ?? '', d = p && protDaten(p); let entwurf = null;
  if (p && !d) return { nr: s.nr, kaputt: true };
  try { entwurf = JSON.parse(speicher.lies(protSchluessel(s))); } catch {}
  if (!darfProtokoll() || !entwurf?.d?.punkte) return { nr: s.nr, etag, d: d ?? neuesProtokoll(s) };
  return entwurf.etag === etag ? { nr: s.nr, etag, d: entwurf.d, offen: true } : { nr: s.nr, etag, d: d ?? neuesProtokoll(s), anderer: entwurf.d };
}
function oeffneProtokoll(s) { gehe('protokoll'); prot = protStand(s); protZuletzt = s.nr; zeichne(); oben(); }

async function legeProtokollAb(s, d) {
  const text = JSON.stringify(d), da = protEintrag(s);
  if ((da?.etag ?? '') !== prot.etag) throw Object.assign(new Error(), { status: 412 });
  if (da) await schreibe(da, { field_9: text });
  else await neuerEintrag({ Title: `Protokoll ${s.titel}`.slice(0, 255), field_1: 'Protokoll', field_2: 'PR-' + s.id, field_7: mitternacht(s.am), field_9: text });
  vergissEntwurf(s); await laden(); prot.etag = protEintrag(s).etag; prot.offen = false;
}

async function protTun(tun) {
  const vorher = prot; prot = { ...prot, art: 'laeuft', gut: '', fehler: '', frage: '' }; zeichne();
  try { const gut = await tun(protSitzung(), prot.d); prot = { ...prot, art: '', gut }; }
  catch (e) {
    await laden().catch(() => {});
    prot = { ...vorher, etag: prot.etag, d: prot.d, art: '', gut: '', frage: '', fehler: e.satz ?? (e.status === 412 ? 'Das Protokoll wurde inzwischen auf einem anderen Gerät geändert. Dein Text ist auf diesem Gerät gesichert. Geh zurück und öffne das Protokoll neu, dann kannst du wählen.' : vorbFehler(e) + ' Dein Text ist auf diesem Gerät gesichert.') };
    if (e.status !== 412 || prot.d) merkeProtokoll();
  }
  zeichne(); oben();
}

const zwischenspeichern = () => protTun(async (s, d) => { await laden(); await legeProtokollAb(s, d); return 'Gespeichert. Du kannst jederzeit weiterschreiben.'; });
const alleEintraege = d => d.punkte.flatMap(p => p.e);

const stelleFertig = () => protTun(async (s, d) => {
  const ohne = alleEintraege(d).find(e => !e.t.trim());
  if (ohne) throw abbruch(`Bei ${ohne.a === 'A' ? 'einer Aufgabe' : 'einem Beschluss'} fehlt noch der Text. Trag ihn ein oder entferne den Eintrag.`);
  const ohneTag = d.punkte.flatMap(besprochen).find(x => x.s === 'datum' && !x.bis);
  if (ohneTag) throw abbruch(`Bei „${ohneTag.was}“ fehlt noch das neue Datum. Trag es ein oder tippe noch einmal auf „Neues Datum“.`);
  await laden();
  if ((protEintrag(s)?.etag ?? '') !== prot.etag) throw Object.assign(new Error(), { status: 412 });
  const heute = inBerlin(new Date()), tagNr = s.am.replaceAll('-', '');
  const naechste = (vor, stellen) => { const n = Math.max(0, ...punkte.map(p => p.id?.startsWith(vor) && /^\d{1,5}$/.test(p.id.slice(vor.length)) ? +p.id.slice(vor.length) : 0)) + 1; return vor + String(n).padStart(stellen, '0'); };
  let haupt = 0;
  for (const p of d.punkte) {
    if (!p.u) haupt++;
    for (const e of p.e) {
      if (e.nr) continue;
      const aufgabe = e.a === 'A', typ = aufgabe ? 'Aufgabe' : 'Beschluss', was = e.t.trim().replace(/\s*\n\s*/g, ' ');
      // Ist beim letzten Versuch die Verbindung abgerissen, steht der Eintrag vielleicht schon in der Liste.
      const schon = punkte.find(x => x.typ === typ && x.was === was && x.seit === s.am && x.wer === (aufgabe ? e.wer : '') && !alleEintraege(d).some(y => y.nr === x.id));
      if (schon) { e.nr = schon.id; continue; }
      const id = aufgabe ? naechste('T-', 2) : naechste(`B-${tagNr}-`, 2), am = mitternacht(s.am);
      const da = await neuerEintrag({ Title: was, field_1: typ, field_2: id, field_7: am, field_8: am, field_12: `TOP ${haupt} (${datum(s.am)})`,
        ...(aufgabe ? { field_4: 'offen', field_9: `Aus der Sitzung am ${datum(s.am)}\n${datum(heute)} ${konto.name}: Angelegt`, ...(e.wer ? { field_3: e.wer } : {}), ...(e.bis ? { field_6: mitternacht(e.bis) } : {}) } : abstimmung(e) ? { field_9: abstimmung(e) } : {}) });
      e.nr = id; punkte.push(punkt(da)); merkeProtokoll();
    }
  }
  await trageBesprochenesEin(s, d);
  d.fertig = true;
  try { await legeProtokollAb(s, d); } catch (e) { d.fertig = false; throw e; }
  return 'Das Protokoll ist fertig. Alle Mitglieder finden es jetzt im Reiter „Sitzung“.';
});
const oeffneWieder = () => protTun(async (s, d) => { await laden(); await legeProtokollAb(s, { ...d, fertig: false }); prot.d.fertig = false; return 'Das Protokoll ist wieder offen. Die anderen sehen es erst, wenn du es wieder fertigstellst.'; });

const abstimmung = e => [['ja', 'Ja'], ['nein', 'Nein'], ['enth', 'Enthaltung']].filter(([k]) => e[k] !== undefined && e[k] !== '').map(([k, n]) => `${n}: ${e[k]}`).join(', ');
const aufgabeText = e => [e.wer || 'noch niemand', e.bis && 'bis ' + datum(e.bis)].filter(Boolean).join(', ');
// Nummern wie in der Tagesordnung: 1., 2. und darunter a., b.
function nummeriert(d) { let i = 0, j = 0; return d.punkte.map(p => ({ ...p, nr: p.u ? buchstabe(j++) + '.' : (j = 0, ++i + '.') })); }
const kopfzeilen = (s, d) => [[langesDatum(s.am), s.ort].filter(Boolean).join(', '), [d.beginn && `Beginn: ${d.beginn} Uhr`, d.ende && `Ende: ${d.ende} Uhr`].filter(Boolean).join(' · ')].filter(Boolean);

// Bausteine für PDF und Word: { t: Text, f: fett, ein: Einzug, nr: davor, breit: Platz dafür, vor: Abstand }
function protokollBausteine(s, d) {
  const b = [{ t: 'Protokoll', f: 1, g: 18 }, { t: s.titel, f: 1, vor: 6 }, ...kopfzeilen(s, d).map(t => ({ t }))];
  if (s.da.length) b.push({ nr: 'Anwesend:', breit: 82, t: s.da.join(', '), vor: 12 });
  if (s.weg.length) b.push({ nr: 'Entschuldigt:', breit: 82, t: s.weg.join(', '), vor: 4 });
  b.push({ t: '', vor: 4 });
  for (const p of nummeriert(d)) {
    const ein = p.u ? 24 : 0, innen = ein + 24;
    b.push({ nr: p.nr, breit: 24, ein, t: p.t, f: 1, vor: p.u ? 6 : 12, halt: 1 });
    for (const z of p.n.split(/\r?\n/).map(x => x.trim()).filter(Boolean)) b.push({ t: z, ein: innen, vor: 2 });
    for (const x of besprochen(p)) b.push({ nr: x.s === 'erledigt' ? 'Erledigt:' : 'Verschoben:', breit: 72, ein: innen, vor: 4, t: besprochenText(x) });
    for (const e of p.e) b.push({ nr: e.a === 'A' ? 'Aufgabe:' : 'Beschluss:', breit: 66, ein: innen, vor: 4, t: e.t.trim().replace(/\s+/g, ' ') + (e.a === 'A' ? ` (${aufgabeText(e)})` : abstimmung(e) ? ` (${abstimmung(e)})` : '') });
  }
  b.push({ nr: 'Protokoll:', breit: 66, t: d.fuehrung || konto.name, vor: 30 });
  return b;
}

async function protokollAls(art, teilen) {
  const s = protSitzung();
  try {
    const blob = await Einladung[art === 'pdf' ? 'blattPdf' : 'blattWord'](protokollBausteine(s, prot.d), briefdaten().verteiler), name = `Protokoll Ausschusssitzung ${datum(s.am)}.${art === 'pdf' ? 'pdf' : 'docx'}`;
    if (!await gibDatei(blob, name, teilen)) return;
    prot.gut = `„${name}“ ist gespeichert. Du findest die Datei bei deinen Downloads.`; prot.fehler = '';
  } catch (e) { if (e.name === 'AbortError') return; prot.gut = ''; prot.fehler = 'Die Datei konnte nicht erstellt werden. Bitte versuche es noch einmal.'; }
  zeichne(); oben();
}

function protokollAnsicht(s, d) {
  const k = el('section', 'ordnung protokoll'), aus = [];
  k.append(el('h2', '', s.titel), ...kopfzeilen(s, d).map(t => el('p', '', t)));
  for (const [n, l] of [['Anwesend', s.da], ['Entschuldigt', s.weg]]) if (l.length) { const p = el('p'); p.append(el('b', '', n + ': '), l.join(', ')); k.append(p); }
  for (const p of nummeriert(d)) {
    k.append(el('h3', p.u ? 'unter' : '', `${p.nr} ${p.t}`)); if (p.n.trim()) k.append(el('p', 'notiz', p.n.trim()));
    for (const y of besprochen(p)) { const x = el('p', 'eintrag'); x.append(el('b', '', y.s === 'erledigt' ? 'Erledigt: ' : 'Verschoben: '), besprochenText(y)); k.append(x); }
    for (const e of p.e) { const x = el('p', 'eintrag'); x.append(el('b', '', e.a === 'A' ? 'Aufgabe: ' : 'Beschluss: '), e.t, el('span', 'm', ` (${e.a === 'A' ? aufgabeText(e) : abstimmung(e) || 'beschlossen'})`)); k.append(x); }
  }
  k.append(el('p', 'm', 'Protokoll: ' + d.fuehrung)); aus.push(k);
  const r = el('div', 'row');
  if (kannTeilen) r.append(knopf('Protokoll teilen', 'p', () => protokollAls('pdf', true)));
  r.append(knopf('Als PDF speichern', kannTeilen ? '' : 'p', () => protokollAls('pdf')), knopf('Als Word speichern', '', () => protokollAls('word'))); aus.push(r);
  if (darfProtokoll()) aus.push(knopf('Protokoll noch einmal ändern', 'text', oeffneWieder));
  return aus;
}

function eintragsform(p, e) {
  const aufgabe = e.a === 'A', f = el('div', 'eintrag'), name = aufgabe ? 'Aufgabe' : 'Beschluss';
  if (e.nr) { f.append(el('b', '', `${name}: `), e.t, el('div', 'm', `${aufgabe ? aufgabeText(e) + ' · ' : abstimmung(e) ? abstimmung(e) + ' · ' : ''}steht schon in der Liste`)); return f; }
  const feld = (n, x, k, ziel = f) => { const l = el('label', '', n); x.value = e[k] ?? ''; x.oninput = () => { e[k] = x.value; merkeProtokoll(); }; l.append(x); ziel.append(l); return x; };
  const t = feld(aufgabe ? 'Aufgabe: Was ist zu tun?' : 'Beschluss: Was wurde beschlossen?', el('textarea'), 't'); t.rows = 2; t.maxLength = 255;
  if (aufgabe) {
    const w = el('select'); w.append(...[...new Set(['', ...(personen ?? []), ...briefdaten().verteiler, e.wer])].map(n => { const o = el('option', '', n || 'noch niemand'); o.value = n; return o; }));
    feld('Wer kümmert sich?', w, 'wer'); const i = el('input'); i.type = 'date'; feld('Bis wann? (freiwillig)', i, 'bis');
  } else {
    const z = el('div', 'stimmzahl');
    for (const [k, n] of [['ja', 'Ja'], ['nein', 'Nein'], ['enth', 'Enthaltung']]) { const i = el('input'); i.type = 'number'; i.min = 0; i.max = 99; i.inputMode = 'numeric'; feld(n, i, k, z); }
    f.append(el('p', 'm', 'Abstimmung (freiwillig)'), z);
  }
  f.append(knopf(`${name} entfernen`, 'text', () => { p.e.splice(p.e.indexOf(e), 1); merkeProtokoll(); zeichne(); }));
  return f;
}

function protokollForm(s, d) {
  const aus = [el('p', 'm', 'Schreib zu jedem Punkt kurz auf, was besprochen wurde. Punkte ohne Text bleiben im Protokoll stehen.')];
  const kopf = el('section', 'neu offen'), feld = (n, typ, k, ziel) => { const l = el('label', '', n), i = el('input'); i.type = typ; i.value = d[k] ?? ''; i.oninput = () => { d[k] = i.value; merkeProtokoll(); }; l.append(i); ziel.append(l); };
  const zeiten = el('div', 'terminzeile gleich'); feld('Beginn', 'time', 'beginn', zeiten); feld('Ende', 'time', 'ende', zeiten);
  kopf.append(el('h2', '', 'Angaben zur Sitzung'), zeiten); feld('Protokoll geschrieben von', 'text', 'fuehrung', kopf);
  kopf.append(el('p', 'frage', s.da.length || s.weg.length ? `Dabei: ${s.da.length} · Entschuldigt: ${s.weg.length}` : 'Die Anwesenheit fehlt noch.'),
    knopf(s.da.length || s.weg.length ? 'Anwesenheit ändern' : 'Anwesenheit eintragen', 'text', () => { gehe('anwesenheit'); anw = { nr: s.nr, protokoll: true }; zeichne(); }));
  aus.push(kopf);
  nummeriert(d).forEach((q, i) => {
    const p = d.punkte[i], f = el('section', 'neu offen'), t = el('textarea'); f.append(el('h2', 'top', `${q.nr} ${p.t}`));
    t.rows = 3; t.value = p.n; t.setAttribute('aria-label', `Notizen zu ${p.t}`); t.placeholder = 'Was wurde besprochen?'; t.oninput = () => { p.n = t.value; merkeProtokoll(); }; f.append(t, ...(i === d.punkte.findIndex(istOffenePunkte) ? protokollAufgaben(s, p) : []), ...p.e.map(e => eintragsform(p, e)));
    const r = el('div', 'row'), dazu = (a, n) => { const b = knopf(`+ ${n}`, '', () => { p.e.push({ a, t: '', ...(a === 'A' ? { wer: '', bis: '' } : {}) }); merkeProtokoll(); zeichne(); [...document.querySelectorAll('[data-top]')[i].querySelectorAll('.eintrag textarea')].at(-1)?.focus(); }); b.setAttribute('aria-label', `${n} zu „${p.t}“`); return b; };
    r.append(dazu('A', 'Aufgabe'), dazu('B', 'Beschluss')); f.append(r); f.dataset.top = i;
    if (p.x && !p.e.length) f.append(knopf('Punkt entfernen', 'text', () => { d.punkte.splice(i, 1); merkeProtokoll(); zeichne(); }));
    aus.push(f);
  });
  if (prot.frage === 'punkt') {
    const f = el('section', 'neu offen'), l = el('label', '', 'Worum ging es?'), i = el('input'), r = el('div', 'row'); i.maxLength = 255; l.append(i);
    r.append(knopf('Punkt hinzufügen', 'p', () => { const t = i.value.trim(); if (!t) { i.focus(); return; } d.punkte.push({ t, u: true, n: '', e: [], x: true }); prot.frage = ''; merkeProtokoll(); zeichne(); }), knopf('Abbrechen', '', () => { prot.frage = ''; zeichne(); })); f.append(l, r); aus.push(f);
  } else aus.push(knopf('Weiteren Punkt hinzufügen', 'text', () => { prot.frage = 'punkt'; zeichne(); }));
  const neu = a => alleEintraege(d).filter(e => e.a === a && !e.nr).length, r = el('div', 'row');
  if (prot.frage === 'fertig') {
    const n = [neu('A') && `${neu('A')} ${neu('A') === 1 ? 'Aufgabe' : 'Aufgaben'}`, neu('B') && `${neu('B')} ${neu('B') === 1 ? 'Beschluss' : 'Beschlüsse'}`].filter(Boolean), b = el('div', 'box hell');
    b.append(el('p', '', `${n.length ? `${n.join(' und ')} ${neu('A') + neu('B') === 1 ? 'kommt' : 'kommen'} in die Liste. ` : ''}Danach können alle Mitglieder das Protokoll lesen.`));
    const o = d.punkte.flatMap(besprochen).filter(x => !x.gut).length; if (o) b.append(el('p', '', o === 1 ? 'Eine offene Aufgabe wird geändert.' : `${o} offene Aufgaben werden geändert.`));
    if (!s.da.length && !s.weg.length) b.append(el('p', '', 'Die Anwesenheit fehlt noch.'));
    r.append(knopf('Ja, fertigstellen', 'p', stelleFertig), knopf('Abbrechen', '', () => { prot.frage = ''; zeichne(); })); b.append(r); aus.push(b);
  } else {
    r.append(knopf('Protokoll fertigstellen', 'p', () => { prot.frage = 'fertig'; zeichne(); document.querySelector('.box.hell:last-of-type')?.scrollIntoView({ block: 'center' }); }), knopf('Zwischenspeichern', '', zwischenspeichern));
    aus.push(r, el('p', 'm', 'Dein Text bleibt auf diesem Gerät erhalten. Mit „Zwischenspeichern“ kannst du auch auf einem anderen Gerät weiterschreiben.'));
  }
  return aus;
}

function protokollseite() {
  if (!prot.nr && protZuletzt) { const z = sitzungen?.find(x => x.nr === protZuletzt); if (z) prot = protStand(z); }
  const s = protSitzung(), aus = [knopf('Zurück', 'text', () => gehe('sitzung')), el('h2', 'gross', 'Protokoll')];
  if (!s) return aus;
  if (prot.kaputt) return [...aus, el('p', 'warnung', 'Dieses Protokoll kann die App nicht lesen. Bitte melde dich beim Vorstand Sport.')];
  aus.push(el('p', '', termintext(s)), ...meldung(prot));
  if (prot.art === 'laeuft') return [...aus, el('div', 'box hell', 'Einen Moment …')];
  if (prot.anderer) {
    const b = el('div', 'box hell', 'Auf diesem Gerät liegt noch ein Text, der nicht gespeichert wurde. In der Liste steht inzwischen ein anderer Stand. Welchen möchtest du nehmen?'), r = el('div', 'row');
    r.append(knopf('Text von diesem Gerät', '', () => { prot.d = prot.anderer; prot.anderer = null; merkeProtokoll(); zeichne(); }), knopf('Stand aus der Liste', '', () => { prot.anderer = null; vergissEntwurf(s); zeichne(); })); b.append(r); return [...aus, b];
  }
  if (prot.d.fertig) return [...aus, ...protokollAnsicht(s, prot.d)];
  return darfProtokoll() ? [...aus, ...protokollForm(s, prot.d)] : [...aus, el('p', '', 'Das Protokoll ist noch nicht fertig.')];
}

// Bereich im Reiter „Sitzung“
function protokollbereich() {
  if (!sitzungen) return [];
  const alle = vergangene(), fertig = alle.filter(protFertig), offen = darfProtokoll() ? alle.filter((s, i) => !protFertig(s) && (!i || protEintrag(s))) : [];
  if (!fertig.length && !offen.length) return [];
  const auf = async s => { if (!personen && darfProtokoll()) await holePersonen(); oeffneProtokoll(s); }, r = el('div', 'row');
  r.append(...offen.map(s => knopf(`Protokoll vom ${datum(s.am)} ${protEintrag(s) || speicher.lies(protSchluessel(s)) ? 'weiterschreiben' : 'schreiben'}`, '', () => auf(s))), ...fertig.slice(0, 3).map(s => knopf(`Protokoll vom ${datum(s.am)} lesen`, '', () => auf(s))));
  const aus = [el('h2', '', 'Protokolle'), r];
  if (fertig.length > 3) { const d = el('details'), x = el('div', 'row'); x.append(...fertig.slice(3).map(s => knopf(`Protokoll vom ${datum(s.am)} lesen`, '', () => auf(s)))); d.append(el('summary', '', `Ältere Protokolle (${fertig.length - 3})`), x); aus.push(d); }
  return aus;
}
