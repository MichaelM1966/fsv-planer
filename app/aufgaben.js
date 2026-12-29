// Aufgaben ändern, die kurze Aufgabenliste und offene Aufgaben im Protokoll. Nutzt die Helfer aus konto.js.
let aufgWer = ''; // Auswahl im Reiter „Aufgaben“: '' = alle, '-' = noch niemand, sonst der Name
const aufgAuf = new Set(); // aufgeklappte Zeilen
const istOffen = p => p.typ === 'Aufgabe' && !['erledigt', 'storniert'].includes(p.status);
const darfAufgabe = p => leitet() || p.wer === konto.name;
const kurzesDatum = t => datum(t).slice(0, 6) + t.slice(2, 4);

async function aendereAufgabe(p) {
  if (!personen) await holePersonen();
  meldungen.set(p.nr, { art: 'aendern', etag: p.etag, was: p.was, wer: p.wer, bis: p.bis }); zeichne();
}

async function speichereAufgabe(p) {
  const m = meldungen.get(p.nr), was = m.was.trim().replace(/\s*\n\s*/g, ' '), heute = inBerlin(new Date()), teile = [];
  const fehlt = !was ? 'Bitte schreib kurz, was zu tun ist.' : m.bis && m.bis !== p.bis && m.bis < heute ? 'Bitte wähle ein Datum ab heute.' : '';
  if (fehlt) { m.fehler = fehlt; zeichne(); return; }
  if (was !== p.was) teile.push('neuer Text');
  if (m.wer !== p.wer) teile.push(m.wer ? `jetzt ${m.wer}` : 'noch niemand');
  if (m.bis !== p.bis) teile.push(m.bis ? `bis ${datum(m.bis)}` : 'ohne Datum');
  if (!teile.length) { meldungen.delete(p.nr); zeichne(); return; }
  meldungen.set(p.nr, { art: 'laeuft' }); zeichne();
  try {
    const vorher = { Title: p.was, field_3: p.wer || null, field_6: p.bis ? mitternacht(p.bis) : null, field_9: p.kommentar || null };
    await schreibe({ nr: p.nr, etag: m.etag }, { Title: was, field_3: m.wer || null, field_6: m.bis ? mitternacht(m.bis) : null, field_9: [p.kommentar, `${datum(heute)} ${konto.name}: Geändert (${teile.join(', ')})`].filter(Boolean).join('\n') });
    const neuer = punkt(await graph(`${EINTRAG.liste}/items/${p.nr}?${FELDER}`));
    meldungen.set(p.nr, { art: 'da', satz: 'Die Änderung ist gespeichert.', vorher, etag: neuer.etag, eigen: p.wer === konto.name });
    punkte = punkte.map(x => x.nr === p.nr ? neuer : x); zeichne();
  } catch (e) {
    if (e.status === 412) { meldungen.set(p.nr, { art: 'fehler', text: 'Die Aufgabe wurde gerade von jemand anderem geändert. Bitte schau noch einmal.' }); await laden().catch(zeichne); return; }
    meldungen.set(p.nr, { ...m, fehler: vorbFehler(e) }); zeichne();
  }
}

function aufgabenform(p) {
  const m = meldungen.get(p.nr), f = el('div', 'neu aendern');
  const feld = (n, e, k) => { const l = el('label', '', n); e.value = m[k]; e.oninput = () => { m[k] = e.value; }; l.append(e); f.append(l); return e; };
  if (m.fehler) { const w = el('p', 'warnung', m.fehler); w.setAttribute('role', 'alert'); f.append(w); }
  const t = feld('Was ist zu tun?', el('textarea'), 'was'), s = el('select'), i = el('input'), r = el('div', 'row'); t.rows = 2; t.maxLength = 255;
  s.append(...[...new Set(['', ...personen, ...briefdaten().verteiler, p.wer])].map(n => { const o = el('option', '', n || 'noch niemand'); o.value = n; return o; })); feld('Wer kümmert sich?', s, 'wer');
  i.type = 'date'; feld('Bis wann? (freiwillig)', i, 'bis');
  r.append(knopf('Speichern', 'p', () => speichereAufgabe(p)), knopf('Abbrechen', '', () => { meldungen.delete(p.nr); zeichne(); })); f.append(r);
  return f;
}

const bearbeitenKnopf = p => { const b = knopf('Bearbeiten', 'text', () => aendereAufgabe(p)); b.setAttribute('aria-label', `„${p.was}“ bearbeiten`); return b; };

// Infos ändert, wer sie eingetragen hat, und die Leitung. Bei mehreren Tagen steht der erste als Zeile „Von:“ im Kommentar, bis ist der letzte.
const infoVon = p => /^\S+ ([^:]+): Angelegt/.exec(p.kommentar)?.[1];
const darfInfo = p => leitet() || infoVon(p) === konto.name;
const tageFehler = (tag1, ende) => ende && !tag1 ? 'Bitte trag auch den ersten Tag ein.' : ende && ende < tag1 ? 'Der letzte Tag liegt vor dem ersten. Bitte prüfe die beiden Tage.' : '';

async function speichereInfo(p) {
  const m = meldungen.get(p.nr), was = m.was.trim().replace(/\s*\n\s*/g, ' '), heute = inBerlin(new Date()), teile = [];
  const ende = m.ende !== m.bis ? m.ende : '', letzter = ende || m.bis, von = ende ? m.bis : '';
  const fehlt = !was ? 'Bitte schreib kurz, worum es geht.' : tageFehler(m.bis, ende) || (letzter && letzter !== p.bis && letzter < heute ? 'Bitte wähle ein Datum ab heute.' : '');
  if (fehlt) { m.fehler = fehlt; zeichne(); return; }
  if (was !== p.was) teile.push('neuer Text');
  if (letzter !== p.bis || von !== p.von) teile.push(letzter ? 'neues Datum' : 'ohne Datum');
  if (!teile.length) { meldungen.delete(p.nr); zeichne(); return; }
  meldungen.set(p.nr, { art: 'laeuft' }); zeichne();
  try {
    const vorher = { Title: p.was, field_6: p.bis ? mitternacht(p.bis) : null, field_9: p.kommentar || null };
    const zeilen = p.kommentar.split(/\r?\n/).filter(z => z && !/^Von: \d/.test(z));
    await schreibe({ nr: p.nr, etag: m.etag }, { Title: was, field_6: letzter ? mitternacht(letzter) : null, field_9: [...zeilen, `${datum(heute)} ${konto.name}: Geändert (${teile.join(', ')})`, ...(von ? ['Von: ' + von] : [])].join('\n') });
    const neuer = punkt(await graph(`${EINTRAG.liste}/items/${p.nr}?${FELDER}`));
    meldungen.set(p.nr, { art: 'da', satz: 'Die Änderung ist gespeichert.', vorher, etag: neuer.etag });
    punkte = punkte.map(x => x.nr === p.nr ? neuer : x); zeichne();
  } catch (e) {
    if (e.status === 412) { meldungen.set(p.nr, { art: 'fehler', text: vorbFehler(e) }); await laden().catch(zeichne); return; }
    meldungen.set(p.nr, { ...m, fehler: vorbFehler(e) }); zeichne();
  }
}

function infobereich(p) {
  const m = meldungen.get(p.nr), d = el('div');
  if (m?.art === 'laeuft') return el('div', 'box', 'Wird eingetragen …');
  if (m?.art === 'aendern') {
    const f = el('div', 'neu aendern'), r = el('div', 'row');
    const feld = (n, e, k) => { const l = el('label', '', n); e.value = m[k]; e.oninput = () => { m[k] = e.value; }; l.append(e); f.append(l); return e; };
    if (m.fehler) { const w = el('p', 'warnung', m.fehler); w.setAttribute('role', 'alert'); f.append(w); }
    const t = feld('Was sollen alle wissen?', el('textarea'), 'was'); t.rows = 2; t.maxLength = 255;
    const i = el('input'), j = el('input'); i.type = j.type = 'date';
    feld('An welchem Tag? (freiwillig)', i, 'bis'); feld('Letzter Tag, nur bei mehreren Tagen', j, 'ende'); j.min = m.bis; i.onchange = () => { j.min = i.value; };
    r.append(knopf('Speichern', 'p', () => speichereInfo(p)), knopf('Abbrechen', '', () => { meldungen.delete(p.nr); zeichne(); })); f.append(r);
    return f;
  }
  if (m?.satz) { const b = el('div', 'box', m.satz); b.setAttribute('role', 'status'); b.append(knopf('Rückgängig', 'text', () => zurueck(p.nr))); d.append(b); }
  if (m?.art === 'fehler') { const b = el('div', 'box', m.text); b.setAttribute('role', 'alert'); d.append(b); }
  if (darfInfo(p) && !vorbei(p)) {
    const b = knopf('Bearbeiten', 'text', () => { meldungen.set(p.nr, { art: 'aendern', etag: p.etag, was: p.was, bis: p.von || p.bis, ende: p.von ? p.bis : '' }); zeichne(); });
    b.setAttribute('aria-label', `„${p.was}“ bearbeiten`); d.append(b);
  }
  return d.childNodes.length ? d : null;
}

// Eine schmale Zeile, ein Tipp darauf zeigt den Rest.
function aufgabenzeile(p) {
  const d = el('details', 'amtszeile'), x = el('summary'), l = el('span', 'werwas'), offen = istOffen(p), m = meldungen.get(p.nr), hilfe = offen && brauchtHilfe(p);
  d.open = aufgAuf.has(p.nr) || !!m || eben.has(p.nr); d.ontoggle = () => { if (d.open) aufgAuf.add(p.nr); else aufgAuf.delete(p.nr); };
  l.append(el('span', 'wer', p.was), el('span', 'amt', [p.wer || 'noch niemand', offen && p.status !== 'offen' && p.status].filter(Boolean).join(' · '))); x.append(l);
  const chips = el('span', 'chips');
  if (offen && p.bis) chips.append(vorbei(p) ? el('span', 'late', 'überfällig') : el('span', 'bis', 'bis ' + kurzesDatum(p.bis)));
  if (hilfe) chips.append(el('span', 'late', 'braucht Hilfe'));
  if (p.status === 'storniert') chips.append(el('span', 'bis', 'storniert'));
  if (chips.childNodes.length) x.append(chips);
  d.append(x);
  if (offen) d.append(el('p', 'stimmen', !p.bis ? 'Ohne Datum' : (vorbei(p) ? 'Überfällig seit ' : 'Bis ') + datum(p.bis)));
  if (p.kommentar) d.append(el('p', 'stimmen notiz', p.kommentar));
  if (!p.archiv && (m || (offen && darfAufgabe(p)))) d.append(meldebereich(p));
  // Offene Aufgaben legt nur die Leitung ins Archiv, damit nichts aus Versehen verschwindet.
  if ((!m || m.art === 'fehler') && (p.archiv || !offen || leitet())) d.append(archivknopf(p));
  return d;
}
function aufgabenliste(liste) { const k = el('section', 'aemter aufgliste'); k.append(...liste.map(aufgabenzeile)); return k; }

function aufgabenseite(alle, fertig) {
  const passt = p => !aufgWer || (aufgWer === '-' ? !p.wer : p.wer === aufgWer), zahl = new Map();
  for (const p of alle) zahl.set(p.wer || '-', (zahl.get(p.wer || '-') ?? 0) + 1);
  if (aufgWer && !zahl.has(aufgWer)) aufgWer = '';
  const aus = [neubereich('Aufgabe')], namen = [...zahl.keys()].filter(n => n !== '-' && n !== konto.name).sort((a, b) => a.localeCompare(b, 'de'));
  if (zahl.size > 1) {
    const l = el('label', 'wohin auswahl', 'Wessen Aufgaben?'), s = el('select');
    s.append(...[['', `Alle (${alle.length})`], ...(zahl.has(konto.name) ? [[konto.name, `Meine (${zahl.get(konto.name)})`]] : []), ...namen.map(n => [n, `${n} (${zahl.get(n)})`]), ...(zahl.has('-') ? [['-', `Noch niemand (${zahl.get('-')})`]] : [])].map(([k, n]) => { const o = el('option', '', n); o.value = k; return o; }));
    s.value = aufgWer; s.onchange = () => { aufgWer = s.value; zeichne(); document.querySelector('.auswahl select')?.focus(); }; l.append(s); aus.push(l);
  }
  const da = alle.filter(passt); aus.push(da.length ? aufgabenliste(da) : el('p', '', 'Gerade ist nichts offen.'));
  if (fertig.length || sammel.art) aus.push(erledigte(fertig));
  return [...aus, knopf('Archiv ansehen', 'text', () => gehe('archiv'))];
}

// Offene Aufgaben im Protokoll: Auswahl steht beim Punkt als o: { Listennummer: { s: 'erledigt'|'datum', bis, was, wer, gut } }.
// Geändert werden die Aufgaben erst beim Fertigstellen, gut = schon eingetragen.
let protAufgabenAuf = false;
const istOffenePunkte = p => /offene (punkte|aufgaben)/i.test(p.t);
const besprochen = p => Object.values(p.o ?? {});
const besprochenText = x => x.was + (x.wer ? ` (${x.wer}` : ' (noch niemand') + (x.s === 'datum' && x.bis ? `, bis ${datum(x.bis)})` : ')');

function protokollAufgaben(s, p) {
  const o = p.o ??= {}, liste = punkte.filter(q => istOffen(q) && !q.archiv && q.seit <= s.am && !o[q.nr]?.gut).sort((a, b) => (a.bis || '9').localeCompare(b.bis || '9'));
  const aus = besprochen(p).filter(x => x.gut).map(x => { const f = el('div', 'eintrag'); f.append(el('b', '', x.s === 'erledigt' ? 'Erledigt: ' : 'Neues Datum: '), besprochenText(x), el('div', 'm', 'steht schon in der Liste')); return f; });
  if (!liste.length) return aus;
  const d = el('details'); d.open = protAufgabenAuf; d.ontoggle = () => { protAufgabenAuf = d.open; };
  d.append(el('summary', '', `Offene Aufgaben (${liste.length})`), el('p', 'm', 'Tippe an, was besprochen wurde. Eingetragen wird es, wenn du das Protokoll fertigstellst.'));
  for (const q of liste) {
    const f = el('div', 'eintrag'), w = el('div', 'wahl'), x = o[q.nr];
    f.append(el('b', '', q.was), el('div', 'm', [q.wer || 'noch niemand', q.bis && (vorbei(q) ? 'überfällig seit ' : 'bis ') + datum(q.bis)].filter(Boolean).join(' · ')));
    for (const [k, n] of [['erledigt', 'Erledigt'], ['datum', 'Neues Datum']]) {
      const b = knopf(n, '', () => { if (x?.s === k) delete o[q.nr]; else o[q.nr] = { s: k, bis: '', was: q.was, wer: q.wer }; merkeProtokoll(); zeichne(); document.querySelector(`[data-auf="${q.nr}-${k}"]`)?.focus({ preventScroll: true }); });
      b.setAttribute('aria-pressed', x?.s === k); b.dataset.auf = `${q.nr}-${k}`; w.append(b);
    }
    f.append(w);
    if (x?.s === 'datum') { const l = el('label', '', 'Neu bis wann?'), i = el('input'); i.type = 'date'; i.value = x.bis; i.oninput = () => { x.bis = i.value; merkeProtokoll(); }; l.append(i); f.append(l); }
    d.append(f);
  }
  return [...aus, d];
}

async function trageBesprochenesEin(s, d) {
  const heute = datum(inBerlin(new Date()));
  for (const [nr, x] of d.punkte.flatMap(p => Object.entries(p.o ?? {}))) {
    if (x.gut) continue;
    let p = null; try { p = punkt(await graph(`${EINTRAG.liste}/items/${nr}?${FELDER}`)); } catch (e) { if (e.status !== 404) throw e; }
    // Der Wortlaut löst bewusst keine Mitteilung an die Leitung aus, sie war ja dabei.
    if (p && istOffen(p)) await schreibe(p, { ...(x.s === 'erledigt' ? { field_4: 'erledigt' } : { field_6: mitternacht(x.bis) }), field_9: [p.kommentar, `${heute} ${konto.name}: In der Sitzung am ${datum(s.am)} ${x.s === 'erledigt' ? 'als erledigt besprochen' : `auf ${datum(x.bis)} verschoben`}`].filter(Boolean).join('\n') });
    x.gut = true; merkeProtokoll();
  }
}
