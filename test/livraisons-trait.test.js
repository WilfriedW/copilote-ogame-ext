/* ENH-561 : demande de Wilfried (2026-12-13). Le camion d'ENH-371, posé sur la
   seule planète qui reçoit, ne disait pas si elle envoyait ou recevait. Un
   trait relie donc, dans la liste des planètes, celle qui envoie à celle qui
   reçoit, le camion au milieu. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, runPage, SOIR }) => {
  const H = 3600e3;
  t('ENH-561 : le panneau publie aussi la planète qui envoie', () => {
    const s = fixtureState(), at = SOIR;
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach((p, i) => { p.stock.at = at; p.gid = String(101 + i); });
    s.moves = [{ id: '77', mission: 3, ret: false, arrival: Math.round((at + 2 * H) / 1000), camp: 'own', hostile: false,
      origin: '1:142:6', dest: '1:142:8', originName: 'Colonie', destName: 'Planète mère', ships: { lc: 30 }, cargo: [300000, 200000, 50000] }];
    const g = loadApp(s, at, ['S', 'simulateDay', 'livData']);
    const l = g.livData(g.simulateDay(), SOIR)['101'][0];
    const colonie = g.S.planets.find(p => p.coords === '1:142:6');
    assert.equal(l.deGid, colonie.gid, JSON.stringify(l));
  });

  const liv = (deGid, dans, pour) => ({ de: 'Colonie', deGid, cargo: [300000, 0, 0], arrivee: Date.now() + dans, heure: '21:40', pour: pour || 'Usine de robots 12' });
  // trois tuiles en colonne, 50 px de haut chacune, la liste à (10, 20)
  const TUILES = [
    { id: '101', nom: 'Planète mère', coords: '1:142:8', rect: { left: 10, right: 160, top: 20, bottom: 70, width: 150, height: 50 } },
    { id: '102', nom: 'Colonie', coords: '1:142:6', rect: { left: 10, right: 160, top: 70, bottom: 120, width: 150, height: 50 } },
    { id: '103', nom: 'Troisième', coords: '1:143:6', rect: { left: 10, right: 160, top: 120, bottom: 170, width: 150, height: 50 } }];

  t('ENH-561 : un trait relie la planète qui envoie à celle qui reçoit, le camion au milieu', () => {
    const r = runPage({ skin: { livs: { '101': [liv('103', H)] } }, planetId: '102', planetes: TUILES });
    const tr = r.traitsLiv();
    assert.equal(tr.length, 1, JSON.stringify(tr));
    const x = tr[0];
    assert.equal(x.de, '103');
    assert.equal(x.a, '101');
    assert.ok(x.pointe, 'une flèche côté receveur');
    assert.equal(x.sens, 'haut', 'le receveur est au-dessus');
    assert.match(x.titre, /Livraison en cours pour Usine de robots 12/);
    assert.match(x.titre, /de Colonie/);
    // du centre de l'une au centre de l'autre, dans le repère de la liste
    assert.equal(x.geo.top, '25px');
    assert.equal(x.geo.height, '100px');
    // le camion de la tuile s'efface : c'est le trait qui parle
    assert.deepEqual(r.camionsRelies(), ['101']);
    assert.equal(r.nomsPlanetes()[0], 'Planète mère', 'le nom relu ne change pas');
    // reposé sans doublon
    r.secousse(); r.majSkin({ livs: { '101': [liv('103', H)] } });
    assert.equal(r.traitsLiv().length, 1, 'un seul trait');
  });

  t('ENH-561 : deux livraisons entre les mêmes planètes font un trait, deux paires deux couloirs', () => {
    const r = runPage({ skin: { livs: { '101': [liv('103', H), liv('103', 2 * H, 'Nanites 4')], '102': [liv('103', H)] } },
      planetId: '102', planetes: TUILES });
    const tr = r.traitsLiv();
    assert.equal(tr.length, 2, JSON.stringify(tr));
    const vers101 = tr.find(x => x.a === '101');
    assert.match(vers101.titre, /Usine de robots 12[\s\S]*Nanites 4/, 'l\'infobulle les liste');
    assert.equal(tr.find(x => x.a === '102').sens, 'haut');
    assert.notEqual(tr[0].geo.width, tr[1].geo.width, 'chaque paire son couloir');
  });

  t('ENH-561 : le trait part avec la livraison ; sans envoyeur connu, le camion reste', () => {
    const r = runPage({ skin: { livs: { '101': [liv('103', H)] } }, planetId: '102', planetes: TUILES });
    r.majSkin({ livs: { '101': [liv('103', -60e3)] } });
    assert.deepEqual(r.traitsLiv(), [], 'arrivée : plus de trait');
    const v = runPage({ skin: { livs: { '101': [liv(undefined, H)] } }, planetId: '102', planetes: TUILES });
    assert.deepEqual(v.traitsLiv(), []);
    assert.deepEqual(Object.keys(v.camions()), ['101']);
    assert.deepEqual(v.camionsRelies(), [], 'le camion se montre');
  });

  t('ENH-561 : planètes en rangée, le trait passe dessous', () => {
    const rang = [
      { id: '101', nom: 'A', coords: '1:1:1', rect: { left: 10, right: 110, top: 20, bottom: 60, width: 100, height: 40 } },
      { id: '102', nom: 'B', coords: '1:1:2', rect: { left: 110, right: 210, top: 20, bottom: 60, width: 100, height: 40 } }];
    const r = runPage({ skin: { livs: { '102': [liv('101', H)] } }, planetId: '101', planetes: rang });
    const x = r.traitsLiv()[0];
    assert.equal(x.sens, 'droite');
    assert.equal(x.geo.left, '50px');
    assert.equal(x.geo.width, '100px');
  });
};
