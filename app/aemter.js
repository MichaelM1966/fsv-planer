// Ämter mit Wahlperiode. Nutzt die Helfer aus konto.js.
// Alles steht in einem Eintrag „Einstellung“ (E-02), Namen also nur in der Liste und nicht hier.
// Erst Zeilen „Sport: Vorname Name“ mit den heutigen Inhabern, zuletzt „Daten: […]“ mit allen Ämtern und Wahlen.
// Teilen sich mehrere ein Amt, steht es mehrmals mit demselben Schlüssel in der Liste.
// Davor „Versammlung: JJJJ-MM-TT“ (nächste Generalversammlung) und „Seit: {Name: Jahr}“ (im Ausschuss seit).
// Ein Amt = { k: fester Schlüssel oder '', name, gruppe, wahlen: [{ wer, am: 'JJJJ-MM-TT', jahre }] }, die letzte Wahl gilt.
// Ohne bekannte Dauer: bis = Jahr der nächsten Wahl oder Bestätigung. ohne: true = Amt ohne Wahl, fehlt also nichts.
let amt = {}, letzteWahl = { am: '', jahre: 0 }; // letzteWahl: füllt das nächste neue Amt vor
const GRUPPEN = ['Vorstand', 'Abteilungen', 'Beisitzer', 'Weitere Ämter'];
// Die festen Ämter braucht die App: für den Platz auf der Tagesordnung und für das Protokoll.
const AEMTER = [['Sport', '1. Vorsitz Sport', 'vorne'], ['Finanzen', '1. Vorsitz Finanzen', 'vorne'], ['Verwaltung', '1. Vorsitz Verwaltung', 'vorne'],
  ['Fußball', 'Abteilungsleitung Fußball', 'abteilung'], ['Jugendfußball', 'Jugendleitung', 'abteilung'], ['Tennis', 'Abteilungsleitung Tennis', 'abteilung'], ['Breitensport', 'Abteilungsleitung Breitensport', 'abteilung'],
  ['Protokoll', 'Protokollführung', '']];

const aemterEintrag = () => punkte.find(p => p.typ === 'Einstellung' && p.id === 'E-02');
const zeileAus = (text, k) => new RegExp(`^${k}: *(.*)$`, 'm').exec(text)?.[1].trim() ?? '';
function aemterliste() {
  const text = aemterEintrag()?.kommentar ?? ''; let da = [];
  try { da = JSON.parse(zeileAus(text, 'Daten') || '[]'); } catch {}
  const fest = AEMTER.flatMap(([k, name, platz]) => da.some(a => a.k === k) ? da.filter(a => a.k === k) : { k, name, gruppe: GRUPPEN[platz === 'vorne' ? 0 : platz ? 1 : 3], wahlen: zeileAus(text, k) ? [{ wer: zeileAus(text, k), am: '', jahre: 0 }] : [] });
  return [...fest, ...da.filter(a => !a.k)];
}
const inhaber = a => a.wahlen.at(-1);
const plusJahre = (t, n) => { const e = (+t.slice(0, 4) + n) + t.slice(4); return e.endsWith('-02-29') && new Date(e + 'T12:00Z').getUTCDate() !== 29 ? e.slice(0, 8) + '28' : e; };
const wahlEnde = w => w?.wer && w.bis ? `${w.bis}-12-31` : w?.wer && w.am && w.jahre ? plusJahre(w.am, w.jahre) : '';
const jahrVon = t => +t.slice(0, 4);
const seitJahre = () => { try { return JSON.parse(zeileAus(aemterEintrag()?.kommentar ?? '', 'Seit') || '{}'); } catch { return {}; } };
const versammlung = () => zeileAus(aemterEintrag()?.kommentar ?? '', 'Versammlung');
// Ohne eingetragenen Termin: bis Ende Juni dieses Jahr, danach oder nach der Versammlung das nächste.
function wahljahr() {
  const heute = inBerlin(new Date()), v = versammlung(), j = jahrVon(heute);
  return v >= heute ? jahrVon(v) : jahrVon(v) === j || +heute.slice(5, 7) > 6 ? j + 1 : j;
}
// Gewählt wird bei der Generalversammlung, deshalb zählt das Jahr und nicht der Tag. rot = hätte schon früher gewählt werden müssen
const wahlstand = a => { const w = inhaber(a), e = wahlEnde(w); return !w?.wer ? 'frei' : !e ? (a.k === 'Protokoll' || w.ohne ? '' : 'offen') : jahrVon(e) < wahljahr() && e < inBerlin(new Date()) ? 'rot' : jahrVon(e) <= wahljahr() ? 'wahl' : ''; };
const wahlenFaellig = () => aemterliste().filter(a => ['rot', 'wahl'].includes(wahlstand(a)));
// Wer schon ein Amt hat, ist in der Auswahl grau. Die Protokollführung zählt nicht, die macht jemand zusätzlich.
const belegt = ausser => new Map(aemterliste().filter((a, i) => i !== ausser && a.k !== 'Protokoll' && inhaber(a)?.wer).map(a => [inhaber(a).wer, a.name]));
const mitglieder = () => [...new Set(aemterliste().map(a => inhaber(a)?.wer).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'de'));
const hatAmt = k => aemterliste().some(a => a.k === k && (inhaber(a)?.wer ?? '').toLowerCase() === konto.name.trim().toLowerCase());

// Wohin die eigenen Themen gehören. Die Leitung hat Punkt 1 auch, solange noch nichts zugeordnet ist.
function meinePlaetze() {
  if (!aemterEintrag()) return leitet() ? ['vorne'] : [];
  return [...new Set(AEMTER.filter(([k, , platz]) => platz && hatAmt(k)).map(([, , platz]) => platz))];
}

async function speichereAemter(liste, gut, gv = versammlung(), seit = seitJahre()) {
  const eingabe = amt, da = aemterEintrag(); amt = { art: 'laeuft' }; zeichne();
  const text = [...AEMTER.map(([k]) => `${k}: ${liste.filter(a => a.k === k).map(a => inhaber(a)?.wer).filter(Boolean).join(', ')}`), 'Versammlung: ' + gv, 'Seit: ' + JSON.stringify(seit), 'Daten: ' + JSON.stringify(liste)].join('\n');
  try {
    if (da) await schreibe(da, { field_9: text });
    else await neuerEintrag({ Title: 'Ämter und Wahlen', field_1: 'Einstellung', field_2: 'E-02', field_9: text });
    amt = { gut }; await laden().catch(() => {});
  } catch (e) { await laden().catch(() => {}); amt = e.status === 412 ? { fehler: vorbFehler(e) } : { ...eingabe, fehler: vorbFehler(e) }; }
  zeichne(); oben();
}

// amt.form = { i: Stelle in der Liste oder -1, neu: neue Wahl oder Berichtigung, art: Auswahl beim Anlegen, name, gruppe, wer, frei: Name eintippen, doppelt, am, jahre }
const VORSCHLAG = ['Beisitzer', 'Kassenprüfung', 'Schriftführung', 'Ehrenvorsitz'], ANDERES = 'Anderes Amt …';
async function amtAuf(i, neueWahl) {
  if (!personen) await holePersonen();
  const a = aemterliste()[i], w = a && inhaber(a), leer = !w?.wer || !w.am;
  amt = { art: 'form', form: { i, neu: neueWahl, art: VORSCHLAG[0], name: a?.name ?? VORSCHLAG[0], gruppe: a?.gruppe ?? GRUPPEN[2], wer: neueWahl || a ? w?.wer ?? '' : '', am: neueWahl ? '' : w?.am || (leer ? letzteWahl.am : ''), jahre: !neueWahl && w?.bis ? 'bis' : !neueWahl && w?.ohne ? 'ohne' : w?.jahre || letzteWahl.jahre, bis: (!neueWahl && w?.bis) || wahljahr() } };
  zeichne(); oben();
}

function amtSpeichern() {
  const f = amt.form, liste = aemterliste(), name = f.name.replace(/\s+/g, ' ').trim(), wer = f.wer.replace(/\s+/g, ' ').trim();
  const fehler = !name ? 'Bitte trag den Namen des Amts ein.' : f.i < 0 && !wer ? 'Bitte wähle eine Person aus.' : (f.neu || liste[f.i]?.wahlen.length > 1) && !f.am ? 'Bitte trag ein, wann gewählt wurde.' : '';
  if (fehler) { amt.fehler = fehler; zeichne(); oben(); return; }
  const fest = f.i < 0 && AEMTER.find(x => x[1] === f.art), gleiche = fest ? liste.filter(x => x.k === fest[0]) : [], leer = gleiche.find(x => !inhaber(x)?.wer);
  if (gleiche.some(x => inhaber(x)?.wer === wer)) { amt.fehler = `${wer} hat dieses Amt schon.`; zeichne(); oben(); return; }
  const wahl = { wer, am: f.am, jahre: +f.jahre || 0, ...(f.jahre === 'bis' ? { bis: f.bis } : f.jahre === 'ohne' ? { ohne: true } : {}) }, a = f.i >= 0 ? liste[f.i] : leer ?? { k: fest?.[0] ?? '', wahlen: [] };
  a.name = gleiche[0]?.name ?? name; a.gruppe = gleiche[0]?.gruppe ?? f.gruppe;
  if (f.neu || leer || !a.wahlen.length) { if (wer || a.wahlen.length) a.wahlen.push(wahl); } else a.wahlen[a.wahlen.length - 1] = wahl;
  a.wahlen.sort((x, y) => x.am.localeCompare(y.am));
  if (f.i < 0 && !leer) liste.push(a);
  if (wahl.am) letzteWahl = { am: wahl.am, jahre: wahl.jahre };
  speichereAemter(liste, f.i < 0 ? `${wer} ist eingetragen (${name}).` : f.neu ? 'Die Wahl ist eingetragen.' : 'Gespeichert.');
}

const dauer = n => n === 1 ? '1 Jahr' : `${n} Jahre`;
const feldIn = (ziel, name, e, wert, tun) => { const l = el('label', '', name); e.value = wert; e.oninput = () => tun(e.value); l.append(e); ziel.append(l); return e; };
const auswahlfeld = werte => { const s = el('select'); s.append(...werte.map(([k, n, aus]) => { const o = el('option', '', n); o.value = k; o.disabled = !!aus; return o; })); return s; };
function amtsform() {
  const f = amt.form, a = f.i >= 0 ? aemterliste()[f.i] : null, d = el('section', 'neu offen'), neuZeichnen = () => { amt.fehler = ''; zeichne(); };
  if (!a) feldIn(d, 'Amt', auswahlfeld([...VORSCHLAG, ...AEMTER.map(x => x[1]), ANDERES].map(n => [n, n])), f.art, v => { f.art = v; f.name = v === ANDERES ? '' : v; f.gruppe = v === VORSCHLAG[0] ? GRUPPEN[2] : v === 'Ehrenvorsitz' ? GRUPPEN[0] : GRUPPEN[3]; neuZeichnen(); });
  if (a ? !f.neu : f.art === ANDERES) {
    feldIn(d, 'Name des Amts', el('input'), f.name, v => { f.name = v; }).maxLength = 100;
    if (!a?.k) feldIn(d, 'Bereich', auswahlfeld(GRUPPEN.map(g => [g, g])), f.gruppe, v => { f.gruppe = v; });
  }
  const vergeben = f.doppelt || a?.k === 'Protokoll' ? new Map() : belegt(f.i), jetzt = a && inhaber(a)?.wer;
  const leute = [...new Set([konto.name, ...briefdaten().verteiler, ...(personen ?? []), ...mitglieder(), f.frei ? '' : f.wer])].filter(Boolean).sort((x, y) => x.localeCompare(y, 'de'));
  feldIn(d, 'Person', auswahlfeld([['', a ? 'Nicht besetzt' : 'Bitte wählen'], ...leute.map(n => vergeben.has(n) && n !== jetzt ? [n, `${n} (${vergeben.get(n)})`, true] : [n, n]), ['+', 'Andere Person …']]), f.frei ? '+' : f.wer, v => { f.frei = v === '+'; f.wer = f.frei ? '' : v; neuZeichnen(); });
  if (f.frei) { const x = feldIn(d, 'Vorname und Nachname', el('input'), f.wer, v => { f.wer = v; }); x.maxLength = 100; x.autocomplete = 'off'; }
  if (vergeben.size) d.append(el('p', 'm klein', 'Grau: hat schon ein Amt.'), knopf('Zweites Amt erlauben', 'text', () => { f.doppelt = true; neuZeichnen(); }));
  const z = el('div', 'terminzeile gleich'), am = el('input'); am.type = 'date'; d.append(z);
  feldIn(z, 'Gewählt am', am, f.am, v => { f.am = v; });
  feldIn(z, 'Gewählt für', auswahlfeld([[0, 'offen'], ...[1, 2, 3, 4, 5].map(n => [n, dauer(n)]), ['bis', `bis zur Wahl ${f.bis}`], ['ohne', 'ohne Wahl']]), f.jahre, v => { f.jahre = v; });
  const r = el('div', 'row'); r.append(knopf('Speichern', 'p', amtSpeichern), knopf('Abbrechen', '', () => { amt = {}; zeichne(); oben(); })); d.append(r);
  const aus = [el('h2', 'gross', !a ? 'Person eintragen' : f.neu ? `Neue Wahl: ${a.name}` : 'Amt bearbeiten'), ...meldung(amt), d];
  if (a && f.neu && a.wahlen.length) aus.push(el('p', 'm', 'Die bisherige Wahl bleibt unter „Früher“ stehen.'));
  if (a && !f.neu && (!a.k || aemterliste().filter(x => x.k === a.k).length > 1)) {
    if (amt.weg) { const b = el('div', 'box hell', `${jetzt ? `${a.name} ${jetzt}` : a.name} mit allen Wahlen löschen?`), q = el('div', 'row'); q.append(knopf('Ja, löschen', 'p', () => speichereAemter(aemterliste().filter((_, i) => i !== f.i), 'Der Eintrag ist gelöscht.')), knopf('Abbrechen', '', () => { amt.weg = false; zeichne(); })); b.append(q); aus.push(b); }
    else aus.push(knopf('Eintrag löschen', 'text', () => { amt.weg = true; zeichne(); }));
  }
  return aus;
}

const zeitraum = w => w.am ? `${jahrVon(w.am)}${w.bis || w.jahre ? ` bis ${w.bis || jahrVon(w.am) + w.jahre}` : ''}` : 'Datum nicht bekannt';
// Eine schmale Zeile je Amt, ein Tipp darauf zeigt den Rest.
function amtszeile(a, i, wieDavor) {
  const w = inhaber(a), stand = wahlstand(a), e = wahlEnde(w), d = el('details', 'amtszeile'), x = el('summary'), links = el('span', 'werwas');
  if (!wieDavor && (a.gruppe !== GRUPPEN[2] || a.name !== VORSCHLAG[0])) links.append(el('span', 'amt', a.name));
  links.append(el('span', w?.wer ? 'wer' : 'wer leer', w?.wer || 'Nicht besetzt')); x.append(links);
  const chip = stand === 'rot' ? ['late', `fällig seit ${jahrVon(e)}`] : stand === 'wahl' ? ['bis ja', `Wahl ${jahrVon(e)}`] : e ? ['bis', `bis ${jahrVon(e)}`] : stand === 'offen' && leitet() ? ['bis leer', w.am ? 'Dauer fehlt' : 'Datum fehlt'] : null;
  if (chip) x.append(el('span', chip[0], chip[1]));
  d.append(x, el('p', 'stimmen', !w?.wer ? 'Zurzeit hat niemand dieses Amt.' : w.am ? `${a.gruppe === GRUPPEN[1] ? 'Im Amt seit' : 'Gewählt am'} ${datum(w.am)}${w.jahre ? `${a.gruppe === GRUPPEN[1] ? ', gewählt oder bestätigt' : ''} für ${dauer(w.jahre)}` : w.bis ? `, nächste Wahl ${w.bis}` : w.ohne ? ', ohne Wahl' : ''}` : 'Das Wahldatum ist noch nicht eingetragen.'));
  const frueher = a.wahlen.slice(0, -1).filter(y => y.wer).reverse();
  if (frueher.length) d.append(el('p', 'stimmen', 'Früher: ' + frueher.map(y => `${y.wer} (${zeitraum(y)})`).join(', ')));
  if (leitet()) {
    const r = el('div', 'links'), b = (n, art) => { const k = knopf(n, 'text', () => amtAuf(i, art)); k.setAttribute('aria-label', `${a.name}${w?.wer ? ' ' + w.wer : ''}: ${n}`); return k; };
    r.append(...(w?.wer ? [b('Neue Wahl', true), b('Bearbeiten', false)] : [b('Person eintragen', false)])); d.append(r);
  }
  return d;
}

let wahlenAuf = false;
function versammlungskarte() {
  const k = el('section', 'ordnung umfrage gv'), v = versammlung(), kommt = v >= inBerlin(new Date()), faellig = wahlenFaellig(), ohne = aemterliste().filter(a => wahlstand(a) === 'offen').length;
  k.append(el('h2', '', 'Nächste Generalversammlung'), el('p', 'vorn', kommt ? langesDatum(v) : `${wahljahr()}, Termin noch offen`));
  if (amt.art === 'gv') {
    const f = el('div', 'neu'), i = el('input'), r = el('div', 'row'); i.type = 'date'; feldIn(f, 'Termin', i, amt.wert ?? v, x => { amt.wert = x; });
    r.append(knopf('Speichern', 'p', () => speichereAemter(aemterliste(), amt.wert ? 'Der Termin ist eingetragen.' : 'Der Termin ist entfernt.', amt.wert ?? v)), knopf('Abbrechen', '', () => { amt = {}; zeichne(); })); f.append(r); k.append(f);
  } else if (leitet()) k.append(knopf(kommt ? 'Termin ändern' : 'Termin eintragen', 'text', () => { amt = { art: 'gv' }; zeichne(); }));
  if (faellig.length) {
    const d = el('details', 'frueher'), l = el('ul', 'zurwahl'), je = new Map(); for (const a of faellig) je.set(a.name, [...(je.get(a.name) ?? []), inhaber(a).wer]);
    l.append(...[...je].map(([n, wer]) => { const li = el('li'); li.append(el('b', '', n + ': '), wer.join(', ')); return li; }));
    d.open = wahlenAuf; d.ontoggle = () => { wahlenAuf = d.open; }; d.append(el('summary', '', faellig.length === 1 ? 'Eine Wahl steht an' : `${faellig.length} Wahlen stehen an`), l); k.append(d);
  }
  else if (!ohne) k.append(el('p', '', 'Es steht keine Wahl an.'));
  if (ohne) k.append(el('p', 'm klein', `Bei ${ohne === 1 ? 'einem Eintrag' : `${ohne} Einträgen`} fehlt noch Wahldatum oder Dauer. Sie sind hier nicht mitgezählt.`));
  return k;
}

// Im Ausschuss seit: eingetragenes Jahr, sonst die früheste bekannte Wahl
const seitWann = n => { const j = [seitJahre()[n], ...aemterliste().flatMap(a => a.wahlen).filter(w => w.wer === n && w.am).map(w => jahrVon(w.am))].filter(Boolean); return j.length ? Math.min(...j) : 0; };
function seitDiagramm() {
  const alle = mitglieder(), jetzt = jahrVon(inBerlin(new Date())), da = alle.map(n => [n, seitWann(n)]).filter(x => x[1]).sort((x, y) => x[1] - y[1] || x[0].localeCompare(y[0], 'de')), k = el('section', 'ordnung umfrage seit');
  k.append(el('h2', '', 'Wer ist seit wann dabei?'));
  if (da.length) {
    const von = Math.min(da[0][1], jetzt - 4), l = el('ul', 'zeitbalken');
    l.append(...da.map(([n, j]) => { const li = el('li'), b = el('span', 'bahn'), s = el('span'); s.style.marginLeft = `${Math.min((j - von) / (jetzt - von), .97) * 100}%`; b.append(s); b.setAttribute('aria-hidden', 'true'); li.append(el('span', 'name', n), b, el('span', 'jahr', j)); return li; }));
    const achse = el('div', 'achse'); achse.setAttribute('aria-hidden', 'true'); achse.append(el('span', '', von), el('span', '', 'heute')); k.append(l, achse);
  }
  const fehlt = alle.length - da.length;
  if (fehlt) k.append(el('p', 'm klein', `Bei ${fehlt === 1 ? 'einer Person' : `${fehlt} Personen`} ist das Jahr noch nicht eingetragen.`));
  if (leitet()) k.append(knopf('Jahre eintragen', 'text', () => { amt = { art: 'seit', werte: { ...seitJahre() } }; zeichne(); oben(); }));
  return k;
}
function seitForm() {
  const f = el('section', 'neu offen'), jetzt = jahrVon(inBerlin(new Date())), r = el('div', 'row');
  f.append(el('p', '', 'Seit welchem Jahr ist die Person im Ausschuss? Leere Felder nimmt die App aus der frühesten Wahl.'));
  for (const n of mitglieder()) { const i = el('input'); i.type = 'number'; i.inputMode = 'numeric'; i.min = 1966; i.max = jetzt; i.placeholder = seitWann(n) || 'Jahr'; feldIn(f, n, i, amt.werte[n] ?? '', v => { amt.werte[n] = v; }).parentElement.className = 'jahrzeile'; }
  r.append(knopf('Speichern', 'p', () => {
    const w = Object.entries(amt.werte).filter(([, j]) => j !== ''), falsch = w.find(([, j]) => !(Number.isInteger(+j) && +j >= 1966 && +j <= jetzt));
    if (falsch) { amt.fehler = `Bei ${falsch[0]} stimmt das Jahr nicht. Möglich ist 1966 bis ${jetzt}.`; zeichne(); oben(); return; }
    speichereAemter(aemterliste(), 'Die Jahre sind eingetragen.', undefined, Object.fromEntries(w.map(([n, j]) => [n, +j])));
  }), knopf('Abbrechen', '', () => { amt = {}; zeichne(); oben(); })); f.append(r);
  return [el('h2', 'gross', 'Im Ausschuss seit'), ...meldung(amt), f];
}

// Wer im Verteiler steht und kein Amt hat, ist meistens Beisitzer.
function beisitzerVorschlag() {
  const hat = belegt(-1), ohne = briefdaten().verteiler.filter(n => !hat.has(n));
  if (!ohne.length) return [];
  if (amt.art !== 'beisitzer') return [knopf(ohne.length === 1 ? '1 Person aus dem Verteiler hat noch kein Amt' : `${ohne.length} Personen aus dem Verteiler haben noch kein Amt`, 'text', () => { amt = { art: 'beisitzer', weg: new Set() }; zeichne(); })];
  const f = el('section', 'neu offen'), r = el('div', 'row'); f.append(el('h2', '', 'Als Beisitzer eintragen?'), el('p', '', 'Nimm den Haken weg, wenn jemand nicht dazugehört.'));
  for (const n of ohne) { const l = el('label', 'haken'), c = el('input'); c.type = 'checkbox'; c.checked = !amt.weg.has(n); c.onchange = () => { if (c.checked) amt.weg.delete(n); else amt.weg.add(n); }; l.append(c, n); f.append(l); }
  r.append(knopf('Eintragen', 'p', () => { const neue = ohne.filter(n => !amt.weg.has(n)); if (neue.length) speichereAemter([...aemterliste(), ...neue.map(wer => ({ k: '', name: VORSCHLAG[0], gruppe: GRUPPEN[2], wahlen: [{ wer, am: '', jahre: 0 }] }))], neue.length === 1 ? 'Eine Person ist als Beisitzer eingetragen.' : `${neue.length} Personen sind als Beisitzer eingetragen.`); }), knopf('Abbrechen', '', () => { amt = {}; zeichne(); })); f.append(r);
  return [f];
}

function aemterseite() {
  if (leitet() && ['form', 'seit'].includes(amt.art)) return [knopf('Zurück', 'text', () => { amt = {}; zeichne(); oben(); }), ...(amt.art === 'form' ? amtsform() : seitForm())];
  const aus = [...meldung(amt)];
  if (amt.art === 'laeuft') return [...aus, el('div', 'box hell', 'Einen Moment …')];
  aus.push(versammlungskarte());
  const liste = aemterliste();
  for (const [n, g] of GRUPPEN.entries()) {
    const teil = liste.map((a, i) => [a, i]).filter(([a]) => a.gruppe === g); if (!teil.length) continue;
    if (n === 2) teil.sort((x, y) => (inhaber(x[0])?.wer ?? '').localeCompare(inhaber(y[0])?.wer ?? '', 'de'));
    const k = el('section', `aemter g${n}`); k.append(el('h2', '', g), ...teil.map(([a, i], j) => amtszeile(a, i, a.name === teil[j - 1]?.[0].name))); aus.push(k);
  }
  if (leitet()) { const r = el('div', 'row'); r.append(knopf('Person oder Amt eintragen', '', () => amtAuf(-1, false))); aus.push(r, ...beisitzerVorschlag()); }
  aus.push(seitDiagramm());
  return aus;
}
