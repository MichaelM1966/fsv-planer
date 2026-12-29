// Ämter mit Wahlperiode. Nutzt die Helfer aus konto.js.
// Alles steht in einem Eintrag „Einstellung“ (E-02), Namen also nur in der Liste und nicht hier.
// Erst Zeilen „Sport: Vorname Name“ mit den heutigen Inhabern, zuletzt „Daten: […]“ mit allen Ämtern und Wahlen.
// Ein Amt = { k: fester Schlüssel oder '', name, gruppe, wahlen: [{ wer, am: 'JJJJ-MM-TT', jahre }] }, die letzte Wahl gilt.
let amt = {};
const GRUPPEN = ['Vorstand', 'Abteilungen', 'Weitere Ämter'];
// Die festen Ämter braucht die App: für den Platz auf der Tagesordnung und für das Protokoll.
const AEMTER = [['Sport', '1. Vorsitz Sport', 'vorne'], ['Finanzen', '1. Vorsitz Finanzen', 'vorne'], ['Verwaltung', '1. Vorsitz Verwaltung', 'vorne'],
  ['Fußball', 'Abteilungsleitung Fußball', 'abteilung'], ['Jugendfußball', 'Jugendleitung', 'abteilung'], ['Tennis', 'Abteilungsleitung Tennis', 'abteilung'], ['Breitensport', 'Abteilungsleitung Breitensport', 'abteilung'],
  ['Protokoll', 'Protokollführung', '']];

const aemterEintrag = () => punkte.find(p => p.typ === 'Einstellung' && p.id === 'E-02');
const zeileAus = (text, k) => new RegExp(`^${k}: *(.*)$`, 'm').exec(text)?.[1].trim() ?? '';
function aemterliste() {
  const text = aemterEintrag()?.kommentar ?? ''; let da = [];
  try { da = JSON.parse(zeileAus(text, 'Daten') || '[]'); } catch {}
  const fest = AEMTER.map(([k, name, platz]) => da.find(a => a.k === k) ?? { k, name, gruppe: GRUPPEN[platz === 'vorne' ? 0 : platz ? 1 : 2], wahlen: zeileAus(text, k) ? [{ wer: zeileAus(text, k), am: '', jahre: 0 }] : [] });
  return [...fest, ...da.filter(a => !a.k)];
}
const inhaber = a => a.wahlen.at(-1);
const plusJahre = (t, n) => { const e = (+t.slice(0, 4) + n) + t.slice(4); return e.endsWith('-02-29') && new Date(e + 'T12:00Z').getUTCDate() !== 29 ? e.slice(0, 8) + '28' : e; };
const wahlEnde = w => w?.wer && w.am && w.jahre ? plusJahre(w.am, w.jahre) : '';
const inMonaten = n => { const d = new Date(); d.setMonth(d.getMonth() + n); return inBerlin(d); };
// rot = abgelaufen, bald = endet in den nächsten sechs Monaten
const wahlstand = a => { const e = wahlEnde(inhaber(a)); return !inhaber(a)?.wer ? 'frei' : !e ? '' : e < inBerlin(new Date()) ? 'rot' : e <= inMonaten(6) ? 'bald' : ''; };
const wahlenFaellig = () => aemterliste().filter(a => ['rot', 'bald'].includes(wahlstand(a)));
const hatAmt = k => (inhaber(aemterliste().find(a => a.k === k))?.wer ?? '').toLowerCase() === konto.name.trim().toLowerCase();

// Wohin die eigenen Themen gehören. Die Leitung hat Punkt 1 auch, solange noch nichts zugeordnet ist.
function meinePlaetze() {
  if (!aemterEintrag()) return leitet() ? ['vorne'] : [];
  return [...new Set(AEMTER.filter(([k, , platz]) => platz && hatAmt(k)).map(([, , platz]) => platz))];
}

async function speichereAemter(liste, gut) {
  const eingabe = amt, da = aemterEintrag(); amt = { art: 'laeuft' }; zeichne();
  const text = [...AEMTER.map(([k]) => `${k}: ${inhaber(liste.find(a => a.k === k))?.wer ?? ''}`), 'Daten: ' + JSON.stringify(liste)].join('\n');
  try {
    if (da) await schreibe(da, { field_9: text });
    else await neuerEintrag({ Title: 'Ämter und Wahlen', field_1: 'Einstellung', field_2: 'E-02', field_9: text });
    amt = { gut }; await laden().catch(() => {});
  } catch (e) { await laden().catch(() => {}); amt = e.status === 412 ? { fehler: vorbFehler(e) } : { ...eingabe, fehler: vorbFehler(e) }; }
  zeichne(); oben();
}

// amt.form = { i: Stelle in der Liste oder -1, neu: neue Wahl oder Berichtigung, name, gruppe, wer, am, jahre }
function amtAuf(i, neueWahl) {
  const a = aemterliste()[i], w = a && inhaber(a), zuletzt = aemterliste().map(x => inhaber(x)?.jahre).filter(Boolean).at(-1) ?? 0;
  amt = { art: 'form', form: { i, neu: neueWahl, name: a?.name ?? '', gruppe: a?.gruppe ?? GRUPPEN[2], wer: w?.wer ?? '', am: neueWahl ? '' : w?.am ?? '', jahre: (neueWahl ? 0 : w?.jahre) || zuletzt } };
  zeichne(); oben();
}

function amtSpeichern() {
  const f = amt.form, liste = aemterliste(), name = f.name.replace(/\s+/g, ' ').trim(), wer = f.wer.replace(/\s+/g, ' ').trim();
  const fehler = !name ? 'Bitte trag den Namen des Amts ein.' : f.neu && f.i >= 0 && !f.am ? 'Bitte trag ein, wann gewählt wurde.' : !f.neu && !f.am && liste[f.i]?.wahlen.length > 1 ? 'Bitte trag ein, wann gewählt wurde.' : '';
  if (fehler) { amt.fehler = fehler; zeichne(); oben(); return; }
  const wahl = { wer, am: f.am, jahre: +f.jahre || 0 }, a = f.i >= 0 ? liste[f.i] : { k: '', wahlen: [] };
  a.name = name; a.gruppe = f.gruppe;
  if (f.neu || !a.wahlen.length) { if (wer || a.wahlen.length) a.wahlen.push(wahl); } else a.wahlen[a.wahlen.length - 1] = wahl;
  a.wahlen.sort((x, y) => x.am.localeCompare(y.am));
  if (f.i < 0) liste.push(a);
  speichereAemter(liste, f.i < 0 ? `„${name}“ ist angelegt.` : f.neu ? 'Die Wahl ist eingetragen.' : 'Gespeichert.');
}

const dauer = n => n === 1 ? '1 Jahr' : `${n} Jahre`;
function amtsform() {
  const f = amt.form, a = f.i >= 0 ? aemterliste()[f.i] : null, d = el('section', 'neu offen');
  const feld = (name, e, k) => { const l = el('label', '', name); e.value = f[k]; e.oninput = () => { f[k] = e.value; }; l.append(e); d.append(l); return e; };
  const wahl = (werte) => { const s = el('select'); s.append(...werte.map(([k, n]) => { const o = el('option', '', n); o.value = k; return o; })); return s; };
  if (!f.neu || !a) {
    feld('Amt', el('input'), 'name').maxLength = 100;
    if (!a?.k) feld('Bereich', wahl(GRUPPEN.map(g => [g, g])), 'gruppe');
  }
  const leute = [...new Set([konto.name, ...briefdaten().verteiler, ...(personen ?? []), ...aemterliste().flatMap(x => x.wahlen.map(w => w.wer))])].filter(Boolean).sort((x, y) => x.localeCompare(y, 'de'));
  const vorschlag = el('datalist'); vorschlag.id = 'leute'; vorschlag.append(...leute.map(n => { const o = el('option'); o.value = n; return o; }));
  const wer = feld('Wer? (leer = nicht besetzt)', el('input'), 'wer'); wer.setAttribute('list', 'leute'); wer.maxLength = 100; wer.autocomplete = 'off'; d.append(vorschlag);
  const am = el('input'); am.type = 'date'; feld('Gewählt am', am, 'am');
  feld('Gewählt für', wahl([[0, 'nicht festgelegt'], ...[1, 2, 3, 4, 5].map(n => [n, dauer(n)])]), 'jahre');
  const r = el('div', 'row'); r.append(knopf('Speichern', 'p', amtSpeichern), knopf('Abbrechen', '', () => { amt = {}; zeichne(); oben(); })); d.append(r);
  const aus = [el('h2', 'gross', !a ? 'Neues Amt' : f.neu ? `Neue Wahl: ${a.name}` : 'Amt bearbeiten'), ...meldung(amt), d];
  if (a && f.neu && a.wahlen.length) aus.push(el('p', 'm', 'Die bisherige Wahl bleibt unter „Früher“ stehen.'));
  if (a && !f.neu && !a.k) {
    if (amt.weg) { const b = el('div', 'box hell', `„${a.name}“ mit allen Wahlen löschen?`), q = el('div', 'row'); q.append(knopf('Ja, löschen', 'p', () => speichereAemter(aemterliste().filter((_, i) => i !== f.i), `„${a.name}“ ist gelöscht.`)), knopf('Abbrechen', '', () => { amt.weg = false; zeichne(); })); b.append(q); aus.push(b); }
    else aus.push(knopf('Amt löschen', 'text', () => { amt.weg = true; zeichne(); }));
  }
  return aus;
}

const zeitraum = w => { const e = wahlEnde(w); return w.am ? `${datum(w.am)}${e ? ' bis ' + datum(e) : ''}` : 'Datum nicht bekannt'; };
function amtszeile(a, i) {
  const li = el('li'), w = inhaber(a), stand = wahlstand(a), e = wahlEnde(w);
  li.append(el('div', 'm amt', a.name), el('div', 'w', w?.wer || 'Nicht besetzt'));
  if (w?.wer && w.am) li.append(el('div', 'm', `Gewählt am ${datum(w.am)}${w.jahre ? ` für ${dauer(w.jahre)}` : ''}`));
  if (e) { const m = el('div', 'm'); m.append(el('span', stand === 'rot' ? 'late' : 'bis', stand === 'rot' ? `Abgelaufen am ${datum(e)}` : `Bis ${datum(e)}`), ...(stand === 'bald' ? [' ', el('span', 'late', 'Wahl steht an')] : [])); li.append(m); }
  else if (w?.wer && leitet()) li.append(el('div', 'm', !w.am ? 'Wahldatum fehlt noch' : 'Dauer fehlt noch'));
  const frueher = a.wahlen.slice(0, -1).filter(x => x.wer).reverse();
  if (frueher.length) { const d = el('details', 'frueher'); d.append(el('summary', '', `Früher (${frueher.length})`), ...frueher.map(x => el('p', 'stimmen', `${x.wer}, ${zeitraum(x)}`))); li.append(d); }
  if (leitet()) {
    const r = el('div', 'links'), b = (n, art) => { const x = knopf(n, 'text', () => amtAuf(i, art)); x.setAttribute('aria-label', `${a.name}: ${n}`); return x; };
    r.append(b('Neue Wahl', true), b('Bearbeiten', false)); li.append(r);
  }
  return li;
}

function aemterseite() {
  const aus = [knopf('Zurück', 'text', () => amt.art === 'form' ? (amt = {}, zeichne()) : gehe('infos'))];
  if (amt.art === 'form' && leitet()) return [...aus, ...amtsform()];
  aus.push(el('h2', 'gross', 'Ämter und Wahlen'), ...meldung(amt));
  if (amt.art === 'laeuft') return [...aus, el('div', 'box hell', 'Einen Moment …')];
  const liste = aemterliste(), faellig = wahlenFaellig(), frei = liste.filter(a => wahlstand(a) === 'frei');
  const k = el('section', 'ordnung umfrage'); k.append(el('h2', '', 'Auf einen Blick'));
  k.append(el('p', '', faellig.length ? 'Diese Wahlen stehen an:' : 'In den nächsten sechs Monaten steht keine eingetragene Wahl an.'));
  if (faellig.length) k.append(el('p', 'vorn', faellig.map(a => a.name).join(', ')));
  if (frei.length) k.append(el('p', '', 'Nicht besetzt: ' + frei.map(a => a.name).join(', ')));
  aus.push(k);
  for (const g of GRUPPEN) { const teil = liste.map((a, i) => [a, i]).filter(([a]) => a.gruppe === g); if (teil.length) aus.push(el('h2', '', g), themenListe(teil.map(([a, i]) => amtszeile(a, i)))); }
  if (leitet()) { const r = el('div', 'row'); r.append(knopf('Weiteres Amt anlegen', '', () => amtAuf(-1, false))); aus.push(r); }
  return aus;
}
