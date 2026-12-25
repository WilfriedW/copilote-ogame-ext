/* ENH-726 : le nom proposé à une nouvelle colonie suit ceux des autres planètes.
   Lancé par test/run.js. */
module.exports = ({ t, assert, app, lu, JOUR }) => {
  const WILFRIED = [['Indigo', '1:88:4'], ['Echo', '1:79:8'], ['Lyra', '1:88:1'], ['Nova', '1:90:1'], ['Alba', '1:90:3'],
    ['Stella', '1:85:3'], ['Cronos', '1:86:15'], ['Iris', '1:90:13'], ['Atlas', '1:92:11']];
  /* Seules les trois premières coordonnées de Geof sont connues : le thème ne
     doit de toute façon pas dépendre des positions. */
  const GEOF = [['Poutinia Prime', '1:134:10'], ['Saguenaia', '2:226:9'], ['Caniculis', '2:220:1'], ['Tabarnakis', '1:134:12'],
    ['Erablis Majoris', '1:135:8'], ['Montrealis', '1:136:13'], ['Tourtierion', '1:137:7'], ['Gaspesion', '1:138:14']];
  const jeu = (noms, plus) => app(s => {
    s.host = 's1-fr.ogame.gameforge.com';
    const mod = s.planets[0];
    s.planets = noms.map(([name, coords], i) => Object.assign(JSON.parse(JSON.stringify(mod)), { id: 'p' + i, gid: String(100 + i), name, coords }));
    if (plus) plus(s);
  }, JOUR);
  const noms = (l, c, n) => jeu(l).nomsProposes(c, n);
  const carte = g => g.dailyMissions(g.simulateDay()).filter(m => /^colo-nom:/.test(m.id));

  t('ENH-726 : la dernière lettre suit la ressource, comme chez Wilfried', () => {
    for (const [c, fin] of [['1:80:15', 's'], ['1:80:2', 'a'], ['1:80:6', 'o']]) {
      const l = noms(WILFRIED, c);
      assert.equal(l.length, 3, c);
      for (const x of l) assert.equal(x.slice(-1), fin, c + ' : ' + x);
    }
  });

  t('ENH-726 : une ressource forcée dans Réglages passe devant la position', () => {
    const g = jeu(WILFRIED.concat([['Colonie', '1:80:15']]), s => { s.settings.grpPl = { p9: 'crystal' }; });
    assert.equal(g.nomsProposes('1:80:15')[0].slice(-1), 'a');
  });

  /* Les lettres de Wilfried sont aussi celles des listes : un modèle inversé
     prouve que la lettre vient des planètes, et qu'un intrus ne l'efface pas. */
  t('ENH-726 : la lettre se lit dans les planètes, malgré un nom hors modèle', () => {
    const inverse = [['Nexus', '1:70:5'], ['Focus', '1:71:6'], ['Base 12', '1:72:7'], ['Bravo', '1:70:1'], ['Tango', '1:71:2']];
    for (const [c, fin] of [['1:80:6', 's'], ['1:80:2', 'o']]) {
      const l = noms(inverse, c);
      assert.ok(l.length === 3 && l.every(x => x.slice(-1) === fin), c + ' : ' + l.join());
    }
  });

  t('ENH-726 : chez Geof, le nom vient de son thème et non du ciel', () => {
    assert.equal(noms(GEOF, '2:220:14')[0], 'Nordikia');
    assert.equal(noms(GEOF, '2:220:2')[0], 'Siropia');
    assert.equal(noms(GEOF, '2:220:8')[0], 'Chicoutimia');
  });

  t('ENH-726 : un nom déjà porté ne se propose pas, casse et suffixe compris', () => {
    const [un, deux, trois] = noms(WILFRIED, '1:80:15');
    const l = noms(WILFRIED.concat([[un.toUpperCase(), '1:70:12'], [deux + ' Prime', '1:71:12']]), '1:80:15');
    assert.ok(!l.includes(un) && !l.includes(deux) && l[0] === trois, l.join());
  });

  t('ENH-726 : sans modèle, un nom est proposé quand même', () => {
    assert.equal(noms([['Planète mère', '1:142:8']], '1:80:15').length, 3);
    assert.deepEqual(noms(WILFRIED, 'n\'importe quoi'), []);
  });

  t('ENH-726 : la carte nomme la colonie, ouvre sa Vue d\'ensemble et donne les noms à copier', () => {
    const g = jeu(WILFRIED.concat([['Colonie', '1:80:15']])), l = carte(g);
    assert.equal(l.length, 1);
    const noms3 = g.nomsProposes('1:80:15');
    assert.equal(l[0].what, `Nommer ta colonie [1:80:15] : ${noms3[0]}`);
    assert.ok(/component=overview&cp=109$/.test(g.missionGo(l[0])), g.missionGo(l[0]));
    for (const x of noms3) assert.ok(g.copyChips(l[0]).includes(`data-copy="${x}"`), x);
  });

  t('ENH-726 : une planète nommée n\'a pas de carte, ni une planète jamais lue dans le jeu', () => {
    assert.equal(carte(jeu(WILFRIED)).length, 0);
    assert.equal(carte(jeu(WILFRIED.concat([['Colonie', '1:80:15']]), s => { delete s.planets[9].gid; })).length, 0);
  });

  t('ENH-726 : la colonisation en route et Outils › Colonie annoncent le nom', () => {
    const g = jeu(WILFRIED, s => {
      s.colo.target = '1:80:15';
      s.moves = [{ mission: 7, own: true, orig: '1:88:4', dest: '1:80:15', arrival: Math.round(JOUR / 1000) + 3600 }];
    }), nom = g.nomsProposes('1:80:15')[0];
    const vol = g.dailyMissions(g.simulateDay()).find(m => m.id === 'colo-fly');
    assert.ok(vol.why.includes(`Nom proposé : ${nom}.`), vol.why);
    g.S.ui.tool = 'colony';
    assert.ok(lu(g.VIEWS.tools()).includes(`Nomme-la : <b>${nom}</b>`));
  });
};
