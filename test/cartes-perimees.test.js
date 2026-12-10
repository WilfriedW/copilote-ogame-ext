/* Demande de Wilfried (2026-12-10) : en revenant après des heures, Aujourd'hui
   montrait des cartes bâties sur un relevé dont on ignorait la date, et
   Empire des stocks d'avant. Au-delà de la durée de confiance (réglable,
   30 min par défaut), les cartes d'Aujourd'hui laissent place à « Actualisation
   nécessaire » et au bouton ; l'alerte d'attaque reste. Wilfried a choisi
   30 min par défaut. Rien n'est relu tout
   seul : c'est le clic du joueur qui relance le relevé (règles Gameforge).
   Lancé par test/run.js. */
const fs = require('fs');
const path = require('path');

module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const MIN = 60e3;
  const W = ['S', 'header', 'render', 'VIEWS', 'REFRESH', 'releveARelire', 'RELEVE_CONFIANCE', 'donneesPerimees'];
  const charge = (age, mod) => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach((p, i) => { p.gid = String(101 + i); p.def = 0; p.stock.at = SOIR - age * MIN; });
    if (mod) mod(s);
    return loadApp(s, SOIR, W, null, true);
  };
  const aujourdhui = g => { g.S.view = 'today'; g.render(); return g.html(); };

  t('confiance : 30 min par défaut ; au-delà, le bouton Actualiser sort', () => {
    assert.equal(charge(29).releveARelire().sort, false);
    const g = charge(31);
    assert.equal(g.releveARelire().sort, true);
    assert.equal(g.donneesPerimees().perime, true);
    assert.equal(charge(29).donneesPerimees().perime, false);
  });

  t('confiance : la durée se règle, et une valeur inconnue retombe sur 30 min', () => {
    assert.deepEqual([...charge(0).RELEVE_CONFIANCE], [30, 60, 120, 240, 360, 720, 1440]);
    assert.equal(charge(61, s => { s.settings.confiance = 120; }).donneesPerimees().perime, false);
    assert.equal(charge(61, s => { s.settings.confiance = 60; }).donneesPerimees().perime, true);
    assert.equal(charge(31, s => { s.settings.confiance = 7; }).donneesPerimees().perime, true);
    assert.equal(charge(29, s => { s.settings.confiance = 7; }).donneesPerimees().perime, false);
  });

  t('confiance : une seule planète relue ne suffit pas, il faut tout l\'empire', () => {
    const g = charge(300, s => { s.planets[0].stock.at = SOIR; });
    assert.equal(g.donneesPerimees().perime, true);
    assert.equal(Math.round(g.donneesPerimees().age / MIN), 300);
  });

  t('Aujourd\'hui périmé : « Actualisation nécessaire » et le bouton à la place des cartes', () => {
    const h = aujourdhui(charge(300));
    const now = h.tdNow || '';
    assert.match(now, /Actualisation nécessaire/);
    assert.match(now, /data-maj/, 'un bouton qui lance le relevé');
    assert.match(now, /5 h/, 'l\'âge du relevé est dit');
    assert.ok(!/class="task"/.test(now), 'aucune carte à suivre');
    assert.equal(h.tdPrios || '', '', 'ni priorités');
    assert.equal(h.tdAlerts || '', '', 'ni conseils');
    assert.equal(h.expoBloc || '', '', 'ni expéditions');
  });

  t('Aujourd\'hui frais : les cartes, sans bandeau', () => {
    const h = aujourdhui(charge(10));
    assert.ok(!/Actualisation nécessaire/.test(h.tdNow || ''));
  });

  t('Empire périmé : l\'âge des stocks est dit en tête', () => {
    const g = charge(300); g.VIEWS.planets(); g.REFRESH.planets();
    assert.match(g.html().empAge || '', /il y a 5 h/);
    const f = charge(10); f.VIEWS.planets(); f.REFRESH.planets();
    assert.equal(f.html().empAge || '', '');
  });

  t('le bouton du bandeau lance le relevé comme celui de l\'en-tête', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'vues', 'evenements.js'), 'utf8');
    assert.match(src, /closest\('\[data-maj\]'\)\)\{ boutonMaj\(\)/);
  });
};
