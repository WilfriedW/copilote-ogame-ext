/* ENH-483 : une planète à la fois dans Maintenant, choix commun à tout le
   panneau ; Expéditions liste les envois sans lignes par planète. Lancé par
   test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'VIEWS', 'REFRESH', 'simulateDay', 'poseChoixPlanete', 'choixPlanete', 'unePlanete', 'lignePlanete'];
  const charge = mod => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.planets.reverse(); // plusieurs planètes ont des cartes dans cet ordre
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };
  const maint = g => { g.VIEWS.today(); g.REFRESH.today(); return g.html().tdNow; };
  const lignes = h => [...h.matchAll(/<details class="card ligne pl-onglet[^"]*"([^>]*)>\s*<summary data-fold="maintenant:([^"]+)"/g)]
    .map(m => ({ id: m[2], cache: /\shidden\b/.test(m[1]), ouvert: /\sopen\b/.test(m[1]) }));

  t('ENH-483 : Maintenant montre une planète, ouverte ; les autres restent écrites, masquées', () => {
    const g = charge(), ls0 = lignes(maint(g));
    assert.ok(ls0.length > 1, 'préalable : plusieurs planètes ont des cartes');
    g.poseChoixPlanete(ls0[1].id);
    const h = maint(g), ls = lignes(h);
    assert.deepEqual(ls.filter(l => !l.cache).map(l => l.id), [ls0[1].id]);
    assert.ok(ls.find(l => l.id === ls0[1].id).ouvert, 'ouverte');
    assert.match(h, /<div class="defnav">/, 'la ligne ‹ planète ▾ ›');
    const pts = [...h.slice(h.indexOf('<div class="defnav-pts">')).matchAll(/data-defpl="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(pts.slice(0, ls.length), ls.map(l => l.id), 'un point par planète qui a quelque chose');
  });

  t('ENH-483 : « Toutes les planètes » rend la liste et Tout ouvrir', () => {
    const g = charge();
    g.poseChoixPlanete('');
    const h = maint(g);
    assert.ok(lignes(h).every(l => !l.cache));
    assert.match(h, /data-plier="maintenant" data-sens="open">Tout ouvrir/);
  });

  t('ENH-483 : le choix est commun à toutes les pages', () => {
    const g = charge(), id = g.S.planets[1].id;
    g.poseChoixPlanete(id);
    const d = g.VIEWS.defense();
    const ids = new Set(g.S.planets.map(p => p.id));
    assert.deepEqual([...d.matchAll(/<summary data-fold="def:([^"]+)"/g)].map(m => m[1]).filter(x => ids.has(x)), [id], 'la Défense suit');
  });

  t('ENH-483 : une planète choisie qui n\'a rien ici laisse la place à une qui a quelque chose', () => {
    const g = charge(), ps = [g.S.planets[0], g.S.planets[1]];
    g.poseChoixPlanete('ailleurs');
    const { p } = g.choixPlanete(ps, () => ({ n: 1, txt: '1 à faire' }));
    assert.ok(ps.includes(p));
  });

  t('ENH-483 : un point compte, et se cercle de rouge sur un critique', () => {
    const g = charge(), ps = g.S.planets.slice(0, 2);
    const { barre } = g.choixPlanete(ps, p => p === ps[0] ? { n: 3, crit: true, txt: '3 à faire' } : { n: 0, txt: 'rien' });
    assert.match(barre, new RegExp(`data-defpl="${ps[0].id}" class="[^"]*crit[^"]*nb"[^>]*>3</button>`));
    assert.match(barre, new RegExp(`data-defpl="${ps[1].id}" class="[^"]*"[^>]*></button>`));
    const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'panel.css'), 'utf8');
    assert.match(css, /\.defnav-pts button\.crit\{outline:2px solid var\(--bad\)/);
  });

  t('ENH-483 : Expéditions liste les envois, sans ligne par planète', () => {
    const g = charge(s => { s.tech.astro = Math.max(1, s.tech.astro || 0); });
    const h = g.VIEWS.expedition() + Object.values(g.html()).join('');
    assert.ok(!/data-fold="expo:/.test(h), 'plus de ligne par planète');
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'vues', 'expedition.js'), 'utf8');
    assert.match(src, /props\.length \? `<ul class="advice cartes">\$\{props\.map\(ligne\)\.join\(''\)\}<\/ul>`/);
    assert.match(src, /sur:`Expédition depuis \$\{planetTag\(planetRef\(x\.p\)\)\}/, 'chaque envoi dit sa planète de départ');
  });
};
