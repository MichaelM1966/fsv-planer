// Farbpaletten. Läuft schon im Kopf der Seite, damit die gewählten Farben sofort da sind. Die Werte stehen in konto.css.
const FARBEN = [
  ['trikot', 'Trikot', 'Schwarz, Weiß und ein Blauton', ['#0a0a0a', '#508fa2', '#f3f4f5']],
  ['meer', 'Meer', 'Blautöne von Nachtblau bis Hellblau', ['#0b1a28', '#23466b', '#2f6f8f', '#54768f', '#eaf1f6']],
  ['abend', 'Abendhimmel', 'Nachtblau, Pflaume und Terrakotta', ['#17171c', '#34506e', '#7b4b6a', '#a65a3c', '#f7f2ee']],
  ['stadion', 'Stadionlicht', 'Kräftiges Blau, Violett und Orangerot', ['#0a0a0a', '#1c5fa8', '#6b4bb0', '#b4491f', '#f1f4f9']],
];
const gewaehlteFarbe = () => { let f = null; try { f = localStorage.getItem('fsv-farbe'); } catch {} return FARBEN.find(x => x[0] === f) ?? FARBEN[1]; };
let farbeJetzt;
function setzeFarbe(f = gewaehlteFarbe()) {
  farbeJetzt = f; document.documentElement.dataset.farbe = f[0];
  document.querySelector('meta[name=theme-color]').content = f[3][0];
}
setzeFarbe();

// Seite „Einstellungen“, gilt nur für das eigene Gerät. Nutzt die Helfer aus konto.js.
function einstellungsseite() {
  const k = el('section', 'ordnung farbwahl');
  k.append(el('h2', '', 'Farben'), el('p', 'm', 'Tippe auf die Farben, die dir gefallen. Das gilt nur für dieses Gerät.'));
  for (const f of FARBEN) {
    const b = knopf('', 'palette', () => { try { localStorage.setItem('fsv-farbe', f[0]); } catch {} setzeFarbe(f); zeichne(); document.querySelector(`[data-palette=${f[0]}]`)?.focus({ preventScroll: true }); }), t = el('span', 'werwas'), m = el('span', 'muster'), an = farbeJetzt[0] === f[0];
    b.dataset.palette = f[0]; b.setAttribute('aria-pressed', an);
    t.append(el('span', 'wer', f[1]), el('span', 'amt', f[2])); for (const c of f[3]) { const s = el('span'); s.style.background = c; m.append(s); }
    b.append(t, m, el('span', 'haekchen', an ? '✓' : '')); k.append(b);
  }
  return [knopf('Zurück', 'text', () => gehe(pfad.at(-2) ?? 'start')), k];
}
