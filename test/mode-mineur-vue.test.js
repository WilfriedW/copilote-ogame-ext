/* ENH-239, 2e partie : la question du mode mineur dans le profil et le bloc
   « Surplus de flotte » d'Outils › Flotte. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const WANT = ['flotteCibleHtml', 'profilFlotteHtml', 'profilBloc', 'VIEWS', 'S'];
  const charge = modifier => {
    const s = fixtureState();
    s.tech.astro = 9; s.tech.hyperdrive = 6; s.tech.impulse = 6;
    s.settings.top1 = 5e9; s.settings.cls = 'explorer';
    s.planets[0].ships = { lc: 1000, pr: 3, ds: 1, pf: 3 };
    s.planets[1].ships = {};
    if (modifier) modifier(s);
    s.planets.forEach(p => { p.stock.at = MIDI; });
    return loadApp(s, MIDI, WANT);
  };
  const mineur = (s, ships) => {
    s.profil = Object.assign({}, s.profil, { style: 'mineur', set: true, flotteExpo: true });
    Object.assign(s.planets[0].ships, ships);
  };

  t('ENH-239 : la question du mode mineur, décochée par défaut, cochée une fois posée', () => {
    const off = charge();
    assert.match(off.profilFlotteHtml(), /data-pflotte="1"(?![^>]*checked)/);
    assert.match(off.profilFlotteHtml(), /mode mineur/);
    const on = charge(s => mineur(s, {}));
    assert.match(on.profilFlotteHtml(), /data-pflotte="1" checked/);
  });

  t('ENH-239 : Réglages et le bloc « Ton profil » posent la question', () => {
    const g = charge(s => { s.profil = Object.assign({}, s.profil, { style: 'mineur', set: true }); });
    assert.match(g.VIEWS.settings(), /data-pflotte="1"/);
    assert.match(g.profilBloc(), /data-pflotte="1"/);
  });

  t('ENH-239 : mode coupé, pas de bloc Surplus de flotte', () => {
    const g = charge(s => { s.planets[0].ships.bb = 300; });
    assert.ok(!/Surplus de flotte/.test(g.flotteCibleHtml(MIDI)));
  });

  t('ENH-239 : le bloc dit le remplissage, le ferrailleur, sa valeur et le surcoût en deutérium', () => {
    const g = charge(s => mineur(s, { bb: 3000 }));
    const h = g.flotteCibleHtml(MIDI);
    assert.match(h, /Surplus de flotte/);
    assert.match(h, /<td>Planète mère<\/td><td>[\d\s ]+BMD<\/td><td>[\d\s ]+BMD<\/td>/, 'remplissage et ferrailleur sur la ligne de la planète');
    assert.match(h, /taux de base de 35 %/);
    assert.match(h, /environ <b>[^<]+<\/b> en équivalent métal/);
    assert.match(h, /Deutérium<\/span> Bombardier : [\d,]+ fois la consommation d'un Chasseur léger par point/);
    assert.match(h, /jamais d'antimatière/);
    // l'aide du tableau ne parle plus de parts égales
    assert.match(h, /le reste en surplus \(mode mineur\)/);
  });

  t('ENH-239 : une planète sans flotte du soir n\'empêche plus le tableau de s\'afficher', () => {
    // la colonie n'a rien : avant, son infobulle de carburant levait une erreur
    const h = charge().flotteCibleHtml(MIDI);
    assert.match(h, /Rien à mettre à l&#39;abri ce soir\.|Rien à mettre à l'abri ce soir\./);
  });

  t('ENH-239 : sans surplus, le bloc le dit', () => {
    const g = charge(s => mineur(s, {}));
    assert.match(g.flotteCibleHtml(MIDI), /Aucun surplus : toute ta flotte sert/);
  });
};
