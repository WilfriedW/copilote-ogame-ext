/* ENH-635 (Geof, 2026-12-19) : quelles planètes du joueur une phalange
   ennemie peut voir. Une flotte qui part d'une planète vue, ou y revient, se
   lit à la phalange ; c'est la base des cartes de lune (quai, nuit,
   expéditions). Tout vient de l'API publique déjà lue. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const SOIR = new Date(2026, 11, 19, 20, 0, 0).getTime();
  const W = ['S', 'porteePhalange', 'lunesEnnemies', 'planeteVue', 'securiteHtml'];
  /* [coords, joueur, id, nom, lune, taille] ; mes planètes en 1:142:8 et 1:142:6. */
  const API = {
    at: { universe: SOIR, players: SOIR },
    scores: {},
    server: { systems: 499, donutSystem: 1 },
    players: { moi: ['Moi', '', '77'], 500: ['Valerio', '', ''], 600: ['Dormeur', 'i', ''], 700: ['Allié', '', '77'], 800: ['Loin', '', ''] },
    planets: [
      ['1:139:7', '500', '1', 'Base', 'Lune', 8000],
      ['1:140:3', '500', '2', 'Sans lune', null, 0],
      ['1:142:9', '600', '3', 'Inactif', 'Lune', 5000],
      ['1:143:2', '700', '4', 'Ami', 'Lune', 5000],
      ['1:142:10', 'moi', '5', 'Ma lune', 'Lune', 5000],
      ['1:172:4', '800', '6', 'Lointaine', 'Lune', 5000],
      ['2:142:4', '800', '7', 'Autre galaxie', 'Lune', 5000]
    ]
  };
  function charge(api = API, rules) {
    const s = fixtureState();
    s.me = 'moi';
    s.planets.forEach(p => { p.stock.at = SOIR; });
    return loadApp(s, SOIR, W, api, null, null, rules);
  }

  t('ENH-635 : portée d\'une phalange de niveau L : L² − 1 systèmes', () => {
    const g = charge();
    assert.equal(g.porteePhalange(1), 0, 'niveau 1 : son seul système');
    assert.equal(g.porteePhalange(5), 24);
    assert.equal(g.porteePhalange(0), 0);
  });

  t('ENH-635 : une lune ennemie active voit la planète, même sans rapport (niveau supposé 5)', () => {
    const g = charge();
    const p = g.S.planets.find(x => x.coords === '1:142:8');
    const v = g.planeteVue(p);
    assert.equal(v.vue, true);
    assert.deepEqual(v.par.map(x => x.coords), ['1:139:7'], 'seule la lune de Valerio');
    const [l] = v.par;
    assert.equal(l.nom, 'Valerio');
    assert.equal(l.distance, 3);
    assert.equal(l.niveau, 5);
    assert.equal(l.suppose, true, 'la ligne dira que le niveau est supposé');
  });

  t('ENH-635 : lunes du joueur, de ses alliés et des inactifs exclues ; planète sans lune ignorée', () => {
    const g = charge();
    const c = g.lunesEnnemies().map(l => l.coords).sort();
    assert.deepEqual(c, ['1:139:7', '1:172:4', '2:142:4']);
  });

  t('ENH-635 : une lune à 30 systèmes avec une phalange au niveau 5 (portée 24) ne voit pas', () => {
    const g = charge();
    const p = g.S.planets.find(x => x.coords === '1:142:8');
    assert.ok(!g.planeteVue(p).par.some(x => x.coords === '1:172:4'), '30 systèmes > 24');
    assert.ok(!g.planeteVue(p).par.some(x => x.coords === '2:142:4'), 'une autre galaxie ne voit pas');
  });

  t('ENH-635 : les systèmes sont en anneau', () => {
    const api = Object.assign({}, API, { planets: [['1:495:3', '500', '1', 'Bout', 'Lune', 8000]] });
    const g = charge(api);
    const p = g.S.planets.find(x => x.coords === '1:142:8');
    p.coords = '1:4:8';
    const v = g.planeteVue(p);
    assert.equal(v.vue, true, 'de 495 à 4 : 8 systèmes par l\'anneau');
    assert.equal(v.par[0].distance, 8);
  });

  t('ENH-635 : le niveau supposé et les exclusions se règlent dans rules.json', () => {
    const rules = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    assert.equal(rules.phalange.niveauSuppose, 5);
    rules.phalange.niveauSuppose = 1;
    rules.phalange.ignorerInactifs = false;
    const g = charge(API, rules);
    const p = g.S.planets.find(x => x.coords === '1:142:8');
    const v = g.planeteVue(p);
    assert.deepEqual(v.par.map(x => x.coords), ['1:142:9'], 'niveau 1 : seul le même système, inactif compris');
  });

  t('ENH-635 : Sécurité dit qui voit chaque planète, et ouvre la Galaxie au système de la lune', () => {
    const g = charge();
    g.S.host = 's1-fr.ogame.gameforge.com';
    const h = g.securiteHtml([]).bloc;
    assert.ok(h.includes('Qui te voit à la phalange'), h.slice(0, 400));
    assert.ok(h.includes('Valerio'));
    assert.ok(/phalange supposée niveau 5/.test(h));
    assert.ok(/galaxy=1&amp;system=139|galaxy=1&system=139/.test(h), 'lien vers le système de la lune');
  });

  t('ENH-635 : sans univers lu, pas de bloc phalange', () => {
    const g = charge(null);
    assert.ok(!g.securiteHtml([]).bloc.includes('Qui te voit à la phalange'));
  });
};
