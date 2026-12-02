/* Le secours d'une planète bridée passe outre le minimum d'un rapatriement :
   seulement quand son énergie est nettement basse (`secours.energieMax` de
   rules.json). Une mère à 82 % attirait 7 000 deut à la fois malgré un
   minimum d'un million. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  const fs = require('fs'), path = require('path');
  const regles = () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8'));
  /** La mère n'a de quoi payer aucune centrale ; la colonie a un petit
      surplus de cristal, bien sous le minimum. `solar` règle l'énergie de la mère. */
  const scene = (solar, rules) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const m = s.planets[0], c = s.planets[1];
    Object.assign(m.b, { lab: 12, smetal: 10, scrystal: 10, sdeut: 9, solar, metal: 22, crystal: 20, deut: 18 });
    m.stock = { m: 1000, c: 1000, d: 1000, at: JOUR };
    Object.assign(s.tech, { energy: 12, astro: 11, espionage: 8, impulse: 6, computer: 10 });
    c.coords = '1:142:6';
    Object.assign(c.b, { metal: 22, crystal: 20, deut: 18, solar: 24, smetal: 9, scrystal: 9, sdeut: 5, shipyard: 2, robot: 6 });
    c.ships = { lc: 200 };
    c.stock = { m: 20000, c: 30000, d: 1000, at: JOUR };
    s.settings.convoiMin = 1000000;
    return loadApp(s, JOUR, ['simulateDay', 'S', 'production'], undefined, undefined, undefined, rules);
  };
  const vols = g => g.simulateDay().sessions[0].acts.filter(a => a.kind === 'transfer' && a.p === 1);

  t('Secours : préalable, la mère tourne à 88 % puis à 58 %', () => {
    assert.equal(scene(23).production(scene(23).S.planets[0]).factor.toFixed(2), '0.88');
    assert.equal(scene(20).production(scene(20).S.planets[0]).factor.toFixed(2), '0.58');
  });

  t('Secours : une mère un peu bridée ne passe plus outre le minimum', () => {
    assert.equal(vols(scene(23)).length, 0, 'à 88 %, le petit convoi ne part pas');
  });

  t('Secours : une mère nettement bridée se fait livrer sa centrale', () => {
    const [a] = vols(scene(20));
    assert.ok(a, 'à 58 %, le secours part sous le minimum');
    assert.match(a.why, /ralenti faute d'énergie/);
  });

  t('Secours : le seuil vient de rules.json', () => {
    assert.equal(regles().secours.energieMax, 0.7);
    const r = regles(); r.secours.energieMax = 0.9;
    assert.equal(vols(scene(23, r)).length, 1, 'à 90 %, une mère à 88 % est secourue');
  });
};
