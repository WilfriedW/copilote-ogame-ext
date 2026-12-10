/* ENH-490 : dans Maintenant, une ressource au plafond qui se règle en
   dépensant n'est plus qu'une carte « Dépenser » : l'en-tête de la planète dit
   déjà qu'elle est pleine (ENH-488). Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'simulateDay', 'aFaire', 'depenseCarte', 'surplusCarte', 'ignKey'];
  const charge = () => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    Object.assign(s.planets[0].b, { metal: 20, solar: 1, smetal: 0 });
    s.planets[0].stock = { m: 9e9, c: 0, d: 0, at: SOIR };
    const g = loadApp(s, SOIR, W);
    const x = g.aFaire(g.simulateDay()).surplus.find(l => l.p.id === 'mere' && l.k === 0);
    assert.ok(x, 'préalable : le métal de la mère est au plafond');
    return { g, x };
  };
  const DEP = { type: 'depense', what: 'Construire 1 lanceur de plasma', cost: [50000, 50000, 30000], kind: 'd', key: 'plasma', p: 0, n: 1 };

  t('ENH-490 : un plafond qui se règle en dépensant = la dépense seule, le constat au survol', () => {
    const { g, x } = charge();
    x.solutions = [DEP];
    const h = g.depenseCarte(x);
    assert.match(h, /<div class="c-titre">Construire 1 lanceur de plasma<\/div>/);
    assert.match(h, /title="Métal : [^"]*au-dessus de la capacité[^"]*">Dépenser · métal</);
    assert.doesNotMatch(h, /au plafond/, 'plus de titre « au plafond »');
    assert.match(h, new RegExp(`data-ign="${g.ignKey(x.c).replace(/\|/g, '\\|')}"[^>]*>Non<`));
    assert.match(g.surplusCarte(x), /Métal au plafond/, 'Conseils garde la carte entière');
  });

  t('ENH-490 : la même dépense pour deux ressources = une carte, refusée pour les deux', () => {
    const { g, x } = charge();
    const y = Object.assign({}, x, { k: 2, c: Object.assign({}, x.c, { valeur: 'd' }), solutions: [DEP] });
    x.solutions = [DEP];
    const h = g.depenseCarte(x, [y]);
    assert.match(h, /Dépenser · métal, deutérium/);
    assert.ok(h.includes(`data-ign-plus="[&quot;${g.ignKey(y.c)}&quot;]"`), 'Non écarte aussi le deutérium');
    const ev = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'vues', 'evenements.js'), 'utf8');
    assert.match(ev, /ig\.dataset\.ignPlus/, 'le clic lit les clés de plus');
  });

  t('ENH-490 : sans dépense (envoi, hangar), la carte entière reste', () => {
    const { g, x } = charge();
    x.solutions = [];
    assert.equal(g.depenseCarte(x), null);
  });
};
