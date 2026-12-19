/* ENH-629 : les rapports d'espionnage du joueur, lus quand il ouvre sa
   messagerie, disent la défense et la flotte de chaque planète d'un
   attaquant ; la carte « Qui t'attaque » désigne la plus faible. Rapports
   réels de s284-fr du 2026-12-19 (test/rapports/espionnage.json) : un complet
   sur Breizh-Fighter, un masqué faute de sondes sur neko, une alerte reçue.
   Lancé par test/run.js. */
const fs = require('fs'), path = require('path');
const { loadApp, fixtureState } = require('./harness');
const { runPage } = require('./page');
const R = JSON.parse(fs.readFileSync(path.join(__dirname, 'rapports', 'espionnage.json'), 'utf8'));

module.exports = ({ t, assert, lu }) => {
  const MESSAGERIE = '?page=ingame&component=messages';
  const lit = espionnages => runPage({ search: MESSAGERIE, espionnages }).envois().find(m => m.type === 'snapshot').data.espions;

  t('ENH-629 : un rapport complet donne défense, flotte et détail par unité', () => {
    const l = lit([R.complet]);
    assert.equal(l.length, 1);
    const r = l[0];
    assert.equal(r.coords, '1:74:10');
    assert.equal(r.lune, false);
    assert.equal(r.joueur, '102514');
    assert.equal(r.nom, 'Breizh-Fighter');
    assert.equal(r.at, 1797647172000);
    assert.equal(r.def, 803592000);
    assert.equal(r.flotte, 148243000);
    assert.equal(r.defense['401'], 229826, 'lanceurs de missiles');
    assert.equal(r.defense['502'], 30, 'missiles d\'interception');
    assert.equal(r.vaisseaux['214'], 8, 'étoiles de la mort');
  });

  t('ENH-629 : défense masquée faute de sondes = inconnue, jamais 0 ; l\'alerte reçue n\'est pas un rapport', () => {
    const l = lit([R.masque, R.alerte]);
    assert.equal(l.length, 1, 'l\'alerte « flotte étrangère repérée » est ignorée');
    assert.equal(l[0].nom, 'neko');
    assert.equal(l[0].def, null);
    assert.equal(l[0].flotte, null);
    assert.equal(l[0].defense, null);
  });

  t('ENH-629 : hors messagerie, rien n\'est lu', () => {
    const d = runPage({ search: '?page=ingame&component=overview', espionnages: [R.complet] }).envois().find(m => m.type === 'snapshot').data;
    assert.equal(d.espions, null);
  });

  t('ENH-629 : le worker garde le plus récent de chaque cible', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
    const fond = new Function('return ' + /function fondEspions[\s\S]*?\n}/.exec(src)[0])();
    const game = {};
    fond(game, [{ coords: '1:74:10', lune: false, at: 2, def: 5 }]);
    fond(game, [{ coords: '1:74:10', lune: false, at: 1, def: 9 }, { coords: '1:74:10', lune: true, at: 3, def: 0, flotte: 0 }, { coords: 'x', at: 4 }]);
    assert.deepEqual(Object.keys(game.espions).sort(), ['1:74:10|L', '1:74:10|P']);
    assert.equal(game.espions['1:74:10|P'].def, 5, 'un rapport plus ancien ne remplace pas');
  });

  /* ---------- la carte ---------- */
  const SOIR = new Date(2026, 11, 19, 20, 0, 0).getTime(), H = 3600e3;
  const API = {
    at: { universe: SOIR },
    players: { 102514: ['Breizh-Fighter', '', ''] },
    planets: [
      ['1:74:10', '102514', '33632415', 'Kerguelen', 'Lune', 8000],
      ['1:80:4', '102514', '33650000', 'Colonie', null, 0],
      ['1:81:5', '102514', '33660000', 'Autre', null, 0]
    ]
  };
  function charge(espions) {
    const s = fixtureState();
    s.host = 's284-fr.ogame.gameforge.com';
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.moves = [{ id: '1', mission: 1, ret: false, arrival: Math.round((SOIR + H) / 1000), camp: 'hostile', hostile: true,
      origin: '1:74:10', dest: '1:142:8', ships: {}, cargo: null }];
    const g = loadApp(s, SOIR, ['S', 'attaquants', 'securiteHtml', 'espionsRecoit'], API);
    g.espionsRecoit(espions);
    return g;
  }
  const rapport = (coords, def, flotte, age, lune) => ({ coords, lune: !!lune, joueur: '102514', nom: 'Breizh-Fighter', at: SOIR - age, def, flotte });

  t('ENH-629 : la carte désigne la plus faible, défense et flotte comprises', () => {
    const g = charge({
      '1:74:10|P': rapport('1:74:10', 803592000, 148243000, 17 * H),
      '1:74:10|L': rapport('1:74:10', 0, 2000000, 2 * H, true),
      '1:80:4|P': rapport('1:80:4', 1500000, 0, H),
      '1:81:5|P': rapport('1:81:5', null, null, H)
    });
    const j = g.attaquants(SOIR).joueurs[0];
    assert.deepEqual(JSON.parse(JSON.stringify(j.faible)), { coords: '1:80:4', lune: false, valeur: 1500000 },
      'la lune a 0 de défense mais 2 M de flotte : la colonie à 1,5 M est plus faible');
    const h = lu(g.securiteHtml([]).alerte);
    const ligne = c => { const i = h.indexOf(`>${c}<`); return h.slice(h.lastIndexOf('c-rem', i), h.indexOf('c-rem', i + 1)); };
    assert.ok(ligne('1:80:4').includes('La plus faible'), 'pastille sur la colonie');
    assert.equal((h.match(/pill good">La plus faible/g) || []).length, 1);
    assert.ok(ligne('1:74:10').includes('défense 803,59 M · flotte 148,24 M · il y a 17h 00m'), ligne('1:74:10'));
    assert.ok(/lune 8\s?000 km : défense 0 · flotte 2,00 M/.test(ligne('1:74:10')), ligne('1:74:10'));
    assert.ok(ligne('1:81:5').includes('défense masquée, renvoie plus de sondes'), 'masquée, pas 0');
    assert.ok(!ligne('1:81:5').includes('La plus faible'));
  });

  t('ENH-629 : une lune sans planète faible l\'emporte, et sans rapport la carte le dit', () => {
    const g = charge({ '1:74:10|L': rapport('1:74:10', 10, 0, H, true) });
    const j = g.attaquants(SOIR).joueurs[0];
    assert.deepEqual(JSON.parse(JSON.stringify(j.faible)), { coords: '1:74:10', lune: true, valeur: 10 });
    const h = lu(g.securiteHtml([]).alerte);
    assert.ok(h.includes('La plus faible : sa lune'));
    assert.ok(h.includes('pas de rapport'), 'les planètes jamais espionnées');
  });
};
