/* ENH-623 : qui m'attaque. Demande de Wilfried (2026-12-19), après une
   attaque subie avec Geof : voir toutes les planètes du joueur qui attaque,
   pour chercher d'un clic une planète moins défendue que celle d'où il part.
   Tout vient de l'API publique déjà lue. Lancé par test/run.js. */
const fs = require('fs'), path = require('path');
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert, lu }) => {
  const SOIR = new Date(2026, 11, 19, 20, 0, 0).getTime(), H = 3600e3;
  const W = ['S', 'attaquants', 'securiteHtml'];
  /* L'univers tel que le worker le range : [coords, joueur, id, nom, lune, taille]. */
  const API = {
    at: { universe: SOIR },
    players: { 500: ['Méchant', '', '77'], 600: ['Voisin', 'v', ''] },
    scores: { 500: [123456, 42] },
    planets: [
      ['1:19:9', '500', '33620001', 'Capitale', 'Lune', 8000],
      ['1:40:4', '500', '33620900', 'Colonie A', null, 0],
      ['2:300:8', '500', '33620500', 'Colonie B', null, 0],
      ['1:20:7', '500', '33620950', 'Récente avec lune', 'Lunette', 5000],
      ['1:50:5', '600', '44000001', 'Chez le voisin', null, 0]
    ]
  };
  function charge(moves, api = API) {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.moves = moves;
    return loadApp(s, SOIR, W, api);
  }
  const vol = (mission, origin, extra) => ({ id: origin + mission, mission, ret: false, arrival: Math.round((SOIR + H) / 1000), camp: 'hostile', hostile: true,
    origin, dest: '1:142:8', originName: '', destName: '', ships: {}, cargo: null, ...extra });

  t('ENH-623 : une attaque liste toutes les planètes de son joueur, lunes comprises', () => {
    const g = charge([vol(1, '1:19:9')]);
    const q = g.attaquants(SOIR);
    assert.equal(q.joueurs.length, 1);
    const j = q.joueurs[0];
    assert.equal(j.nom, 'Méchant');
    assert.equal(j.rang, 42);
    assert.deepEqual(j.planetes.map(p => p.coords), ['1:40:4', '2:300:8', '1:20:7', '1:19:9'],
      'sans lune d\'abord, puis la plus récente');
    const dep = j.planetes.find(p => p.depart);
    assert.equal(dep.coords, '1:19:9', 'la planète de départ est marquée');
    assert.equal(j.planetes.filter(p => p.depart).length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(dep.lune)), { nom: 'Lune', taille: 8000 });
    assert.ok(!j.planetes.some(p => p.nom === 'Chez le voisin'), 'pas les planètes d\'un autre joueur');
    assert.equal(j.planetes.find(p => p.coords === '2:300:8').proche.systemes, null, 'autre galaxie que les miennes');
  });

  t('ENH-623 : la carte nomme le joueur et ouvre chaque système dans la Galaxie', () => {
    const g = charge([vol(1, '1:19:9', { originLune: true }), vol(6, '1:40:4')]);
    const h = lu(g.securiteHtml([]).alerte);
    assert.ok(h.includes('Qui t\'attaque'));
    assert.ok(h.includes('Attaque de <b>Méchant</b>'), h.slice(0, 400));
    assert.ok(h.includes('4 planètes connues, 2 lunes'));
    assert.ok(h.includes('classé 42e'));
    assert.ok(h.includes('Départ (lune)'), 'partie de la lune');
    for (const [g1, s1] of [[1, 19], [1, 40], [2, 300], [1, 20]])
      assert.ok(new RegExp(`data-go="[^"]*galaxy=${g1}&system=${s1}"`).test(h), `lien Galaxie ${g1}:${s1}`);
    assert.ok(h.includes('Seul un rapport d\'espionnage dit leur défense'), 'la carte ne prétend pas savoir laquelle est faible');
    assert.equal((h.match(/Départ/g) || []).length, 2, 'les deux planètes de départ');
  });

  t('ENH-623 : un espionnage seul montre aussi son joueur', () => {
    const g = charge([vol(6, '1:50:5')]);
    const h = lu(g.securiteHtml([]).alerte);
    assert.ok(h.includes('Espionnage de <b>Voisin</b>'));
    assert.ok(h.includes('en mode vacances'));
  });

  t('ENH-623 : un départ absent de l\'univers publié est dit, sans carte inventée', () => {
    const g = charge([vol(1, '3:3:3')]);
    const q = g.attaquants(SOIR);
    assert.equal(q.joueurs.length, 0);
    assert.equal(q.inconnus.length, 1);
    const h = lu(g.securiteHtml([]).alerte);
    assert.ok(h.includes('Départ absent de l\'univers publié'));
  });

  t('ENH-623 : rien d\'hostile, rien à dire ; mes flottes ne comptent pas', () => {
    const g = charge([{ ...vol(1, '1:19:9'), camp: 'own', hostile: false }]);
    assert.equal(g.attaquants(SOIR).joueurs.length, 0);
    assert.ok(!lu(g.securiteHtml([]).alerte).includes('Qui t\'attaque'));
  });

  t('ENH-623 : un univers rangé par une version d\'avant se lit encore', () => {
    const g = charge([vol(1, '1:19:9')], { ...API, planets: API.planets.map(x => x.slice(0, 2)) });
    const j = g.attaquants(SOIR).joueurs[0];
    assert.equal(j.planetes.length, 4);
    assert.ok(j.planetes.every(p => p.lune === null));
  });

  t('ENH-623 : le worker garde id, nom et lune de chaque planète de universe.xml', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
    const attrs = /const attrs = [^\n]*/.exec(src)[0];
    const lit = new Function(attrs + '\nreturn ' + /function planetesUnivers[\s\S]*?\n}/.exec(src)[0])();
    const xml = `<?xml version="1.0"?><universe timestamp="1" serverId="fr284">
<planet id="33620001" player="500" name="Capitale" coords="1:19:9"><moon id="33620002" name="Lune" size="8000"/></planet>
<planet id="33620900" player="500" name="Colonie &amp; co" coords="1:40:4"/>
<planet id="1" player="7" name="Vide" coords="1:1:1"></planet>
</universe>`;
    assert.deepEqual(lit(xml), [
      ['1:19:9', '500', '33620001', 'Capitale', 'Lune', 8000],
      ['1:40:4', '500', '33620900', 'Colonie & co', null, 0],
      ['1:1:1', '7', '1', 'Vide', null, 0]
    ]);
  });
};
