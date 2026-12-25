// Ämter: Wer einen festen Tagesordnungspunkt hat, trägt seine Themen direkt darunter ein. Nutzt die Helfer aus konto.js.
// Ein Eintrag „Einstellung“ (E-02) mit Zeilen „Sport: Vorname Name“. Namen stehen nur in der Liste, nicht hier.
let amt = {};
const AEMTER = [['Sport', '1. Vorsitz Sport', 'vorne'], ['Finanzen', '1. Vorsitz Finanzen', 'vorne'], ['Verwaltung', '1. Vorsitz Verwaltung', 'vorne'],
  ['Fußball', 'Abteilungsleitung Fußball', 'abteilung'], ['Jugendfußball', 'Jugendleitung', 'abteilung'], ['Tennis', 'Abteilungsleitung Tennis', 'abteilung'], ['Breitensport', 'Abteilungsleitung Breitensport', 'abteilung']];

const aemterEintrag = () => punkte.find(p => p.typ === 'Einstellung' && p.id === 'E-02');
const wahlAus = text => Object.fromEntries(AEMTER.map(([k]) => [k, new RegExp(`^${k}: *(.*)$`, 'm').exec(text)?.[1].trim() ?? '']));
// Wohin die eigenen Themen gehören. Die Leitung hat Punkt 1 auch, solange noch nichts zugeordnet ist.
function meinePlaetze() {
  const e = aemterEintrag(); if (!e) return leitet() ? ['vorne'] : [];
  const werte = wahlAus(e.kommentar), ich = konto.name.trim().toLowerCase();
  return [...new Set(AEMTER.filter(([k]) => werte[k].toLowerCase() === ich).map(([, , platz]) => platz))];
}

async function speichereAemter() {
  const eingabe = amt, text = AEMTER.map(([k]) => `${k}: ${eingabe.werte[k]}`).join('\n'); amt = { art: 'laeuft' }; zeichne();
  try {
    const da = aemterEintrag();
    if (da) await schreibe(da, { field_9: text });
    else await neuerEintrag({ Title: 'Ämter für die Tagesordnung', field_1: 'Einstellung', field_2: 'E-02', field_9: text });
    await laden(); amt = { gut: 'Die Ämter sind gespeichert.' };
  } catch (e) { await laden().catch(() => {}); amt = { ...eingabe, art: 'offen', gut: '', fehler: vorbFehler(e) }; }
  zeichne(); oben();
}

function aemterseite() {
  const aus = [knopf('Zurück', 'text', () => gehe('sitzung')), el('h2', 'gross', 'Ämter zuordnen'), ...meldung(amt)];
  if (!leitet()) return aus;
  if (amt.art === 'laeuft') return [...aus, el('div', 'box hell', 'Einen Moment …')];
  amt.werte ??= wahlAus(aemterEintrag()?.kommentar ?? '');
  const alle = [...new Set([konto.name, ...briefdaten().verteiler, ...(personen ?? []), ...Object.values(amt.werte)])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'de'));
  for (const [platz, titel] of [['vorne', 'Punkt 1: Vorsitzende'], ['abteilung', 'Punkt 2: Abteilungen']]) {
    const f = el('section', 'neu offen'); f.append(el('h2', '', titel));
    for (const [k, name] of AEMTER.filter(a => a[2] === platz)) {
      const l = el('label', '', name), w = el('select');
      w.append(...['', ...alle].map(n => { const o = el('option', '', n || 'noch niemand'); o.value = n; return o; }));
      w.value = amt.werte[k]; w.onchange = () => { amt.werte[k] = w.value; amt.art = 'offen'; }; l.append(w); f.append(l);
    }
    aus.push(f);
  }
  const r = el('div', 'row'); r.append(knopf('Ämter speichern', 'p', speichereAemter));
  return [...aus, r];
}
