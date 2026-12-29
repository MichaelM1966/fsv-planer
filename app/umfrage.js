// Terminumfrage und Anwesenheit im Reiter „Sitzung“. Nutzt die Helfer aus konto.js.
// Umfrage: ein Eintrag „Umfrage“ (U-01) mit Zeilen „Ort: …“, „Termin: JJJJ-MM-TT HH:MM“ und nach der Auswahl „Sitzung: Nummer Termin“.
// Die Zeile „TT.MM.JJJJ Name: Angelegt“ löst den Flow aus, der die Mitteilung aufs Handy verschickt.
// Antwort: ein Eintrag „Antwort“ je Person mit Zeilen „JJJJ-MM-TT HH:MM = ja“. Die Nummer ist „U-01 Name“, denn die Liste lässt jede Nummer nur einmal zu. So kommen sich zwei Leute nie in die Quere.
let umf = {}, anw = {};
const PASST = [['ja', 'Passt'], ['vielleicht', 'Vielleicht'], ['nein', 'Passt nicht']], DABEI = [['da', 'Dabei'], ['entschuldigt', 'Fehlt'], ['offen', 'Offen']];
const APP = 'https://michaelm1966.github.io/fsv-planer/';

const umfragen = () => punkte.filter(p => p.typ === 'Umfrage' && !p.archiv);
const gewaehlterTermin = u => /^Sitzung: (\d+) (.+)$/m.exec(u.kommentar);
const offeneUmfrage = () => umfragen().filter(u => !gewaehlterTermin(u)).at(-1);
const umfrageort = u => /^Ort: (.+)$/m.exec(u.kommentar)?.[1].trim() ?? '';
const termineVon = u => [...u.kommentar.matchAll(/^Termin: (\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?\s*$/gm)].map(([, am, zeit = '']) => ({ am, zeit, key: zeit ? `${am} ${zeit}` : am }));
const antwortenVon = u => punkte.filter(p => p.typ === 'Antwort' && p.id?.startsWith(u.id + ' ') && !p.archiv).map(p => ({ p, wer: p.wer, werte: Object.fromEntries([...p.kommentar.matchAll(/^(\S+(?: \d{2}:\d{2})?) = (ja|vielleicht|nein)\s*$/gm)].map(m => [m[1], m[2]])) }));
const eigene = u => antwortenVon(u).find(a => a.wer === konto.name);
// Kommt später ein Termin dazu, gilt die Antwort erst wieder, wenn auch er beantwortet ist.
const vollstaendig = (u, a) => termineVon(u).every(t => a.werte[t.key]);
const meineAntwort = u => { const a = eigene(u); return a && vollstaendig(u, a) ? a : undefined; };
const termintext = t => langesDatum(t.am) + (t.zeit ? ` · ${t.zeit}\u00a0Uhr` : '');
const neuerEintrag = fields => graph(EINTRAG.liste + '/items', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
const oben = () => scrollTo(0, 0);

function auswahl(name, werte, wert, tun) {
  const g = el('div', 'wahl'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', name);
  for (const [k, n] of werte) { const b = knopf(n, k, () => { for (const x of g.children) x.setAttribute('aria-pressed', x === b); tun(k); }); b.setAttribute('aria-pressed', k === wert); g.append(b); }
  return g;
}

function meldung(z) {
  const aus = [];
  if (z.fehler) { const f = el('p', 'warnung', z.fehler); f.setAttribute('role', 'alert'); aus.push(f); }
  if (z.gut) { const g = el('p', 'box hell', z.gut); g.setAttribute('role', 'status'); aus.push(g); }
  return aus;
}

// Führt etwas aus und zeigt dabei „Einen Moment …“. Bei einem Fehler steht die Eingabe wieder da.
async function umfTun(tun) {
  const eingabe = { ...umf, fehler: '', gut: '' }; umf = { art: 'laeuft' }; zeichne();
  try { umf = await tun(eingabe) ?? {}; await laden(); }
  catch (e) { umf = { ...eingabe, fehler: e.satz ?? vorbFehler(e) }; await laden().catch(zeichne); }
  oben();
}
const abbruch = satz => Object.assign(new Error(satz), { satz });

const eingetragen = e => [...new Set(e.termine.filter(t => t.am).map(t => (t.am + ' ' + t.zeit).trim()))].sort();
const ortVon = e => e.ort.replace(/\s+/g, ' ').trim();

const starteUmfrage = () => umfTun(async e => {
  const heute = inBerlin(new Date()), termine = eingetragen(e);
  if (termine.length < 2) throw abbruch('Bitte trag mindestens zwei Termine ein.');
  if (termine[0].slice(0, 10) < heute) throw abbruch('Bitte wähle nur Tage ab heute.');
  await laden();
  if (offeneUmfrage()) throw abbruch('Es läuft schon eine Umfrage.');
  const nummer = Math.max(0, ...punkte.map(p => +/^U-(\d{1,5})$/.exec(p.id ?? '')?.[1] || 0)) + 1, ort = ortVon(e);
  await neuerEintrag({ Title: 'Termin für die nächste Sitzung', field_1: 'Umfrage', field_2: 'U-' + String(nummer).padStart(2, '0'), field_9: [...(ort ? ['Ort: ' + ort] : []), ...termine.map(t => 'Termin: ' + t), `${datum(heute)} ${konto.name}: Angelegt`].join('\n') });
  return { gut: 'Die Umfrage läuft. Wer Erinnerungen eingeschaltet hat, bekommt eine Mitteilung. Teile sie auch in WhatsApp, damit alle sie sehen.' };
});

// Antworten hängen am Termin selbst. Bei unveränderten Terminen bleiben sie deshalb gültig.
const aendereTermine = u => umfTun(async e => {
  const heute = inBerlin(new Date()), termine = eingetragen(e), ort = ortVon(e);
  if (!termine.length) throw abbruch('Mindestens ein Termin muss stehen bleiben.');
  await laden();
  const jetzt = offeneUmfrage(); if (jetzt?.nr !== u.nr) throw abbruch('Die Umfrage ist schon beendet.');
  const bisher = termineVon(jetzt).map(t => t.key), neu = termine.filter(t => !bisher.includes(t));
  if (neu.some(t => t.slice(0, 10) < heute)) throw abbruch('Bitte wähle nur Tage ab heute.');
  const rest = jetzt.kommentar.split('\n').filter(z => z.trim() && !/^(Ort|Termin): /.test(z));
  await schreibe(jetzt, { field_9: [...(ort ? ['Ort: ' + ort] : []), ...termine.map(t => 'Termin: ' + t), ...rest].join('\n') });
  return { gut: neu.length && antwortenVon(jetzt).length ? 'Gespeichert. Wer schon geantwortet hat, wird in der App nach den neuen Terminen gefragt.' : 'Gespeichert.' };
});

const sendeAntwort = u => umfTun(async e => {
  const termine = termineVon(u);
  if (termine.some(t => !e.werte[t.key])) throw abbruch('Bitte antworte bei jedem Termin.');
  await laden();
  if (offeneUmfrage()?.nr !== u.nr) throw abbruch('Die Umfrage ist schon beendet.');
  const text = termine.map(t => `${t.key} = ${e.werte[t.key]}`).join('\n'), da = eigene(u);
  if (da) await schreibe(da.p, { field_9: text });
  else await neuerEintrag({ Title: 'Antwort von ' + konto.name, field_1: 'Antwort', field_2: `${u.id} ${konto.name}`, field_3: konto.name, field_9: text });
  return { gut: 'Danke, deine Antwort ist gespeichert.' };
});

async function neueSitzung(am, zeit, ort) {
  const jahr = am.slice(0, 4), nummer = naechsteNummer();
  const titel = `${sitzungen.filter(x => x.gremium === 'Ausschuss' && x.am.startsWith(jahr)).length + 1}. Ausschusssitzung ${jahr}`;
  return graph(EINTRAG.sitzungen + '/items', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { Title: titel, field_1: 'S-' + nummer, field_2: mitternacht(am), field_3: 'Ausschuss', Uhrzeit: zeit || null, Ort: ort || null } }) });
}

const nimmTermin = (u, t) => umfTun(async () => {
  await laden();
  const jetzt = offeneUmfrage(); if (jetzt?.nr !== u.nr) throw abbruch('Die Umfrage ist schon beendet.');
  // Gibt es an dem Tag schon eine Sitzung, wird sie genommen. So entsteht auch nach einem Fehler keine zweite.
  const da = sitzungen.find(s => s.gremium === 'Ausschuss' && s.am === t.am), nr = da?.nr ?? (await neueSitzung(t.am, t.zeit, umfrageort(jetzt))).id;
  if (da && t.zeit && da.zeit !== t.zeit) await graph(`${EINTRAG.sitzungen}/items/${nr}/fields`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'If-Match': da.etag }, body: JSON.stringify({ Uhrzeit: t.zeit }) });
  await schreibe(jetzt, { field_9: `${jetzt.kommentar.trim()}\nSitzung: ${nr} ${t.key}` });
  return { gut: `Die Sitzung am ${termintext(t)} ist eingetragen.`, fertig: { u: u.nr, sitzung: da ? null : nr } };
});

const terminZurueck = ({ u, sitzung }) => umfTun(async () => {
  await laden();
  const p = punkte.find(x => x.nr === u), s = sitzungen.find(x => x.nr === sitzung);
  if (s && topZeilen(s).length) throw abbruch('Für diese Sitzung gibt es schon eine Tagesordnung. Deshalb bleibt sie stehen.');
  await schreibe(p, { field_9: p.kommentar.replace(/\n?Sitzung: .*$/m, '') });
  if (s) await graph(`${EINTRAG.sitzungen}/items/${s.nr}`, { method: 'DELETE' });
  return { gut: 'Die Umfrage läuft wieder.' };
});

const beendeUmfrage = u => umfTun(async () => { await schreibe(u, { Archiviert: true }); return { gut: 'Die Umfrage ist beendet, es wurde kein Termin eingetragen.' }; });

async function teileUmfrage(u) {
  const text = `Wann passt euch die nächste Sitzung?\n${termineVon(u).map(t => '- ' + termintext(t)).join('\n')}\n\nBitte antwortet in der App unter „Sitzung“:\n${APP}`;
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
    await navigator.clipboard.writeText(text); umf = { gut: 'Der Text ist kopiert. Füge ihn in WhatsApp ein.' };
  } catch (e) { if (e.name === 'AbortError') return; umf = { fehler: 'Das Teilen hat nicht geklappt.' }; }
  zeichne();
}

const kurzerTermin = t => termintext(t).replace(/ \d{4}(?= ·|$)/, '');
// Vorne liegt, wer am öftesten „Passt“ hat, bei Gleichstand zählt „Vielleicht“. Sind alle gleich, liegt keiner vorne.
function zwischenstand(u) {
  const alle = antwortenVon(u), termine = termineVon(u), zahl = (t, w) => alle.filter(a => a.werte[t.key] === w).length;
  const punkte = t => zahl(t, 'ja') * 1000 + zahl(t, 'vielleicht'), beste = Math.max(...termine.map(punkte)), vorne = termine.filter(t => punkte(t) === beste);
  const wer = [...new Set([...briefdaten().verteiler, ...alle.map(a => a.wer)])], fehlt = wer.filter(n => !alle.some(a => a.wer === n && vollstaendig(u, a)));
  return { vorne: zahl(vorne[0], 'ja') && (termine.length === 1 || vorne.length < termine.length) ? vorne : [], ja: zahl(vorne[0], 'ja'), alle: wer.length, da: wer.length - fehlt.length, fehlt };
}
function werVorne(z) {
  if (!z.da) return [el('p', '', 'Noch hat niemand abgestimmt.')];
  if (!z.vorne.length) return [el('p', '', 'Noch liegt kein Termin vorne.')];
  return [el('p', 'm', z.vorne.length === 1 ? 'Vorne liegt' : 'Gleichauf vorne liegen'), ...z.vorne.map(t => el('p', 'vorn', kurzerTermin(t))), el('p', '', `Passt bei ${z.ja} von ${z.da} ${z.da === 1 ? 'Antwort' : 'Antworten'}.`)];
}

// Karte auf der Startseite und im Reiter „Sitzung“, solange die Umfrage läuft
function umfragekarte() {
  const u = offeneUmfrage(); if (!u) return null;
  const meine = meineAntwort(u), z = zwischenstand(u), k = el('section', 'ordnung umfrage'), r = el('div', 'row'), anzahl = termineVon(u).length;
  if (meine) k.append(el('h2', '', 'Terminumfrage läuft'), ...werVorne(z), el('p', '', z.fehlt.length ? `${z.da} von ${z.alle} ${z.da === 1 ? 'hat' : 'haben'} abgestimmt.` : 'Alle haben abgestimmt.'));
  else k.append(el('h2', '', 'Wann passt es dir?'), el('p', '', eigene(u) ? 'Es gibt neue Termine. Bitte antworte noch einmal.' : `Für die nächste Sitzung ${anzahl === 1 ? 'steht ein Termin' : `stehen ${anzahl} Termine`} zur Auswahl. Bitte stimm ab.`));
  r.append(knopf(meine ? 'Umfrage ansehen' : 'Jetzt abstimmen', meine ? '' : 'p', () => gehe('umfrage'))); k.append(r);
  return k;
}

// Dasselbe Formular zum Starten und, mit der laufenden Umfrage u, zum Ändern
function umfrageformular(u) {
  const f = el('section', 'neu offen'); f.append(el('p', '', u ? 'Ändere, ergänze oder entferne Termine. Antworten zu unveränderten Terminen bleiben erhalten.' : 'Trag die Termine ein, die zur Auswahl stehen.'));
  umf.termine.forEach((t, i) => {
    const z = el('div', 'terminzeile');
    for (const [typ, k, n] of [['date', 'am', `${i + 1}. Termin`], ['time', 'zeit', 'Uhrzeit']]) { const l = el('label', '', n), e = el('input'); e.type = typ; e.value = t[k]; if (k === 'am') e.min = inBerlin(new Date()); e.oninput = () => { t[k] = e.value; }; l.append(e); z.append(l); }
    f.append(z);
    if (umf.termine.length > 1) { const w = knopf('Termin entfernen', 'text', () => { umf.termine.splice(i, 1); zeichne(); }); w.setAttribute('aria-label', `${i + 1}. Termin entfernen`); f.append(w); }
  });
  f.append(knopf('Noch ein Termin', 'text', () => { umf.termine.push({ am: '', zeit: umf.termine.at(-1)?.zeit ?? '19:30' }); zeichne(); }));
  const l = el('label', '', 'Ort'), o = el('input'); o.maxLength = 255; o.value = umf.ort; o.oninput = () => { umf.ort = o.value; }; l.append(o);
  const r = el('div', 'row'); r.append(...(u ? [knopf('Speichern', 'p', () => aendereTermine(u)), knopf('Abbrechen', '', () => { umf = {}; zeichne(); oben(); })] : [knopf('Umfrage starten', 'p', starteUmfrage), knopf('Abbrechen', '', () => { umf = {}; gehe('sitzung'); })])); f.append(l, r);
  return f;
}

// Das Wichtigste zuerst: Wer liegt vorne, wer fehlt noch?
function standkasten(u) {
  const z = zwischenstand(u), k = el('section', 'ordnung umfrage');
  k.append(el('h2', '', 'Zwischenstand'), ...werVorne(z));
  k.append(el('h2', 'fehlt', z.fehlt.length ? `Noch nicht abgestimmt: ${z.fehlt.length} von ${z.alle}` : 'Alle haben abgestimmt'));
  if (z.fehlt.length) k.append(el('p', '', [...z.fehlt].sort((a, b) => a.localeCompare(b, 'de')).join(', ')));
  return k;
}

function ergebnis(u) {
  const alle = antwortenVon(u), { vorne } = zwischenstand(u), wer = (t, w) => alle.filter(a => a.werte[t.key] === w).map(a => a.wer).sort((a, b) => a.localeCompare(b, 'de'));
  if (!alle.length) return [];
  return [el('h2', '', 'Alle Termine'), themenListe(termineVon(u).map(t => {
    const erster = vorne.some(v => v.key === t.key), li = el('li', erster ? 'erster' : ''), balken = el('div', 'balken'); balken.setAttribute('aria-hidden', 'true');
    li.append(el('div', 'w', termintext(t))); if (erster) li.append(el('span', 'bis', vorne.length === 1 ? 'Liegt vorne' : 'Gleichauf vorne'));
    for (const [w] of PASST) { const n = wer(t, w).length; if (n) { const b = el('span', w); b.style.flexGrow = n; balken.append(b); } } li.append(balken);
    for (const [w, n] of PASST) { const l = wer(t, w); if (l.length) { const m = el('p', 'stimmen'); m.append(el('b', '', `${n}: ${l.length}`), ` (${l.join(', ')})`); li.append(m); } }
    if (!leitet()) return li;
    const r = el('div', 'row');
    if (umf.art === 'nehmen' && umf.key === t.key) { li.append(el('p', '', 'Diesen Tag als Sitzung eintragen? Die Umfrage ist damit beendet.')); r.append(knopf('Ja, eintragen', 'p', () => nimmTermin(u, t)), knopf('Abbrechen', '', () => { umf = {}; zeichne(); })); }
    else r.append(knopf('Diesen Termin nehmen', '', () => { umf = { art: 'nehmen', key: t.key }; zeichne(); }));
    li.append(r); return li;
  }))];
}

function umfrageseite() {
  const aus = [knopf('Zurück', 'text', () => gehe('sitzung')), el('h2', 'gross', 'Terminumfrage'), ...meldung(umf)], u = offeneUmfrage();
  if (umf.art === 'laeuft') return [...aus, el('div', 'box hell', 'Einen Moment …')];
  if (umf.fertig) {
    const s = naechste(); if (s && s.nr !== umf.fertig.sitzung && umf.fertig.sitzung) aus.push(el('p', '', `Auf der Startseite steht sie, sobald die Sitzung am ${datum(s.am)} vorbei ist.`));
    aus.push(knopf('Rückgängig', 'text', () => terminZurueck(umf.fertig))); return aus;
  }
  if (!u) { aus.push(umf.art === 'neu' && leitet() ? umfrageformular() : el('p', '', 'Gerade läuft keine Umfrage.')); return aus; }
  if (umf.art === 'termine' && leitet()) { aus.push(umfrageformular(u)); return aus; }
  const meine = meineAntwort(u);
  if (umfrageort(u)) aus.push(el('p', '', 'Ort: ' + umfrageort(u)));
  if (!meine || umf.art === 'antwort') {
    umf.werte ??= { ...eigene(u)?.werte }; const f = el('section', 'neu offen'); f.append(el('h2', '', 'Wann passt es dir?'));
    for (const t of termineVon(u)) f.append(el('p', 'frage', termintext(t)), auswahl(termintext(t), PASST, umf.werte[t.key], w => { umf.art = umf.art || 'antwort'; umf.werte[t.key] = w; }));
    const r = el('div', 'row'); r.append(knopf('Antwort senden', 'p', () => sendeAntwort(u))); if (meine) r.append(knopf('Abbrechen', '', () => { umf = {}; zeichne(); })); f.append(r); aus.push(f);
  }
  aus.push(standkasten(u));
  if (meine && umf.art !== 'antwort') aus.push(knopf('Meine Antwort ändern', 'text', () => { umf = { art: 'antwort' }; zeichne(); oben(); }));
  if (leitet()) { const r = el('div', 'row'); r.append(knopf('Termine bearbeiten', '', () => { umf = { art: 'termine', ort: umfrageort(u), termine: termineVon(u).map(({ am, zeit }) => ({ am, zeit })) }; zeichne(); oben(); }), knopf('Umfrage teilen', '', () => teileUmfrage(u))); aus.push(r); }
  aus.push(...ergebnis(u));
  if (leitet()) {
    if (umf.art === 'beenden') { const b = el('div', 'box hell', 'Umfrage beenden, ohne einen Termin zu nehmen?'), r = el('div', 'row'); r.append(knopf('Ja, beenden', 'p', () => beendeUmfrage(u)), knopf('Abbrechen', '', () => { umf = {}; zeichne(); })); b.append(r); aus.push(b); }
    else aus.push(knopf('Umfrage ohne Termin beenden', 'text', () => { umf = { art: 'beenden' }; zeichne(); }));
  }
  return aus;
}

// Anwesenheit: Solange nichts gespeichert ist, kommt der Vorschlag aus den Antworten zum gewählten Termin.
const namen = t => (t ?? '').split(/[,;\n]/).map(n => n.trim()).filter(Boolean);
function anwesenheitVon(s) {
  const u = umfragen().find(x => gewaehlterTermin(x)?.[1] === s.nr), key = u && gewaehlterTermin(u)[2].trim(), antworten = u ? antwortenVon(u) : [], fest = !!(s.da.length || s.weg.length);
  const wer = [...new Set([...briefdaten().verteiler, ...antworten.map(a => a.wer), ...s.da, ...s.weg])];
  return { fest, umfrage: !!u, werte: Object.fromEntries(wer.map(n => [n, fest ? s.da.includes(n) ? 'da' : s.weg.includes(n) ? 'entschuldigt' : 'offen' : { ja: 'da', nein: 'entschuldigt' }[antworten.find(a => a.wer === n)?.werte[key]] ?? 'offen'])) };
}
const zaehle = w => Object.values(anw.werte).filter(x => x === w).length;

async function speichereAnwesenheit(s) {
  const eingabe = anw, wer = w => Object.keys(eingabe.werte).filter(n => eingabe.werte[n] === w), da = wer('da'), weg = wer('entschuldigt');
  const { protokoll } = eingabe; anw = { nr: s.nr, protokoll, art: 'laeuft' }; zeichne();
  try {
    await graph(`${EINTRAG.sitzungen}/items/${s.nr}/fields`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'If-Match': s.etag }, body: JSON.stringify({ field_4: da.length, field_5: weg.length, field_6: weg.join(', ') || null, AnwesendNamen: da.join(', ') || null }) });
    await laden(); anw = { nr: s.nr, protokoll, gut: 'Die Anwesenheit ist gespeichert.' };
  } catch (e) { await laden().catch(() => {}); anw = { ...eingabe, art: 'offen', gut: '', fehler: vorbFehler(e) }; }
  zeichne(); oben();
}

function anwesenheitsseite() {
  const s = sitzungen?.find(x => x.nr === anw.nr), aus = [knopf(anw.protokoll ? 'Zurück zum Protokoll' : 'Zurück', 'text', () => { if (anw.protokoll && s) oeffneProtokoll(s); else gehe('sitzung'); }), el('h2', 'gross', 'Anwesenheit'), ...meldung(anw)];
  if (!s) return aus;
  aus.push(el('p', '', langesDatum(s.am)));
  if (anw.art === 'laeuft') return [...aus, el('div', 'box hell', 'Einen Moment …')];
  const v = anwesenheitVon(s); anw.werte ??= v.werte;
  if (!v.fest) aus.push(el('p', 'm', v.umfrage ? 'Das ist der Vorschlag aus der Umfrage. Ändere, was nicht stimmt, und speichere dann.' : 'Zu dieser Sitzung gab es keine Umfrage. Tippe bei jedem an, was stimmt, und speichere dann.'));
  const summe = el('p', 'summe'), zeige = () => { summe.textContent = `Dabei: ${zaehle('da')} · Fehlt: ${zaehle('entschuldigt')} · Offen: ${zaehle('offen')}`; }; zeige();
  const ul = themenListe(Object.keys(anw.werte).sort((a, b) => a.localeCompare(b, 'de')).map(n => { const li = el('li', 'person'); li.append(el('div', 'w', n), auswahl(n, DABEI, anw.werte[n], w => { anw.werte[n] = w; anw.art = 'offen'; zeige(); })); return li; }));
  const r = el('div', 'row'); r.append(knopf('Anwesenheit speichern', 'p', () => speichereAnwesenheit(s)));
  return [...aus, summe, ul, r];
}

// Der ganze Reiter: offene Umfrage zuerst, dann die Tagesordnung, darunter Umfrage und Anwesenheit
function sitzungsreiter() {
  const u = offeneUmfrage(), karte = umfragekarte(), zuerst = u && !meineAntwort(u), aus = [...(zuerst ? [karte] : []), ...vorbereiten()];
  if (karte && !zuerst) aus.push(karte);
  aus.push(...protokollbereich());
  if (!leitet() || !sitzungen) return aus;
  const heute = inBerlin(new Date()), s = naechste(), alt = sitzungen.filter(x => x.gremium === 'Ausschuss' && x.am < heute).sort((a, b) => b.am.localeCompare(a.am))[0], r = el('div', 'row'), auf = x => () => { gehe('anwesenheit'); anw = { nr: x.nr }; zeichne(); };
  if (!u) r.append(knopf('Terminumfrage starten', '', () => { const zeit = s?.zeit || letzte()?.zeit || '19:30'; gehe('umfrage'); if (umf.art !== 'neu') umf = { art: 'neu', ort: letzte()?.ort ?? '', termine: [1, 2, 3].map(() => ({ am: '', zeit })) }; zeichne(); }));
  if (s) r.append(knopf(`Anwesenheit am ${datum(s.am)}`, '', auf(s)));
  if (alt) r.append(knopf(`Anwesenheit am ${datum(alt.am)}`, '', auf(alt)));
  return [...aus, el('h2', '', 'Termin und Anwesenheit'), r];
}
