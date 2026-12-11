/* Choix de Wilfried (2026-12-11) : en journée, les convois vers les cibles
   déplacent déjà les transporteurs ; Rééquilibrer ne sort que dans les heures
   qui précèdent la mise à l'abri (rules.json reequilibre.avantAbriH), pour
   que chaque planète parte à l'abri avec sa soute. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert, fcEmpire, MIDI }) => {
  const charge = (now, rules) => {
    const s = fixtureState();
    fcEmpire(s);
    s.planets.forEach(p => { p.stock.at = now; });
    return loadApp(s, now, ['reequilibreCartes', 'fcFenetre'], undefined, undefined, undefined, rules);
  };
  const regles = h => Object.assign(JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8')), h == null ? {} : { reequilibre: { avantAbriH: h } });

  t('Rééquilibrer : rien en journée, loin de la mise à l\'abri', () => {
    const g = charge(MIDI, regles());
    assert.equal(g.reequilibreCartes(MIDI).length, 0, 'à 14 h, pas de carte');
  });

  t('Rééquilibrer : les cartes sortent dans les heures avant la mise à l\'abri', () => {
    const rappel = charge(MIDI, regles()).fcFenetre(MIDI).rappel;
    const avant = rappel - 3600e3;
    const g = charge(avant, regles());
    assert.ok(g.reequilibreCartes(avant).length > 0, 'une heure avant le rappel, les cartes sont là');
    const tot = rappel - 4 * 3600e3;
    assert.equal(charge(tot, regles()).reequilibreCartes(tot).length, 0, 'quatre heures avant, pas encore');
  });

  t('Rééquilibrer : la fenêtre se règle dans rules.json', () => {
    const rappel = charge(MIDI, regles()).fcFenetre(MIDI).rappel, tot = rappel - 4 * 3600e3;
    assert.ok(charge(tot, regles(5)).reequilibreCartes(tot).length > 0, 'avec 5 h, quatre heures avant suffit');
  });
};
