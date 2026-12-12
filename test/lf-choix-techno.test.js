/* Demande de Wilfried (2026-12-12) : la fenêtre du jeu qui fait choisir la
   technologie d'un emplacement de forme de vie désigne celle qui sert le
   profil. Fenêtre relevée sur s284-fr (planète Roctas, emplacement 7) : la
   technologie de la race en tête, gratuite ; quatre autres contre 400
   artéfacts, dont un doublon de la gratuite, sans bouton. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert, runPage }) => {
  const MIDI = new Date(2026, 11, 12, 14, 0, 0).getTime();
  const ICI = '33659710';
  const panneau = (modifier) => {
    const s = fixtureState();
    s.planets.forEach((p, i) => { p.stock.at = MIDI; p.gid = String(101 + i); });
    s.planets[0].gid = ICI; s.planets[0].race = 'rocktal';
    s.settings.cls = 'collector';
    s.profil = Object.assign({}, s.profil, { style: 'mineur', set: true });
    if (modifier) modifier(s);
    return loadApp(s, MIDI, ['choixTechnoData', 'S']);
  };
  const SONDAGE = 'Chaque avancée de sondage en profondeur augmente la production de métal sur toutes les planètes.';
  const FENETRE = [
    { id: 12207, titre: 'Roctas : Sondage en profondeur', texte: SONDAGE, bouton: 'gratuit' },
    { id: 11207, titre: 'Les Humains : Terraformeur à haute performance', texte: 'Chaque avancée du terraformeur à haute performance réduit le coût, l`énergie requise et la durée de construction du terraformeur.', bouton: 'payant' },
    { id: 12207, titre: 'Roctas : Sondage en profondeur', texte: SONDAGE },
    { id: 13207, titre: 'Mécas : IA de drone améliorée', texte: 'Chaque avancée de l`IA de drone améliorée permet de réduire le coût et le temps de recherche des technologies d`espionnage.', bouton: 'payant' },
    { id: 14207, titre: 'Kaeleshs : Neuro-interface', texte: 'Grâce à la neuro-interface, vos projets de recherche peuvent être menés à terme plus rapidement. Chaque avancée permet d`augmenter la vitesse de recherche.', bouton: 'payant' }
  ];
  const page = (lfChoix, fenetre) => runPage({ skin: { lfChoix }, planetId: ICI, search: '?page=ingame&component=lfresearch', choixTechno: fenetre || FENETRE });

  t('choix de techno (panneau) : poids du profil, classe, race de chaque planète, races des technologies', () => {
    const d = panneau().choixTechnoData();
    assert.equal(d.poids.mines, 3); assert.equal(d.poids.espio, 1);
    assert.equal(d.cls, 'collector'); assert.equal(d.style, 'Mineur');
    assert.equal(d.races[ICI], 'rocktal');
    assert.deepEqual(d.prefixes, { humans: '11', rocktal: '12', mechas: '13', kaelesh: '14' });
    assert.ok(d.motifs.length > 5);
  });

  t('choix de techno (page) : un mineur collecteur se voit conseiller Sondage en profondeur, gratuit', () => {
    const r = page(panneau().choixTechnoData()).choixTechno();
    assert.ok(r[0] && r[0].top, JSON.stringify(r));
    assert.match(r[0].txt, /production des mines/);
    assert.match(r[0].txt, /toutes tes planètes/);
    assert.match(r[0].txt, /Gratuite.*Sélectionner/);
    assert.equal(r.filter(x => x && x.top).length, 1, 'une seule technologie désignée');
    assert.match(r[2].txt, /déjà proposée gratuitement/, 'le doublon sans bouton dit pourquoi');
    assert.match(r[3].txt, /espionnage, poids 1 sur 3/);
    // vu en jeu : posée en fin de bloc, la ligne passait sous le bouton du jeu
    assert.ok(r.every(x => x.rang === 1), 'juste sous la description : ' + JSON.stringify(r.map(x => x.rang)));
  });

  t('choix de techno (page) : un explorateur passe aux expéditions, et une technologie payante peut l\'emporter', () => {
    const d = panneau(s => { s.settings.cls = 'explorer'; s.profil.style = 'explorateur'; }).choixTechnoData();
    const fen = FENETRE.concat([{ id: 14208, titre: 'Kaeleshs : Gravitation', texte: 'Augmente les ressources trouvées lors des expéditions.', bouton: 'payant' }]);
    const r = page(d, fen).choixTechno();
    assert.ok(r[5].top, JSON.stringify(r));
    assert.match(r[5].txt, /expéditions, que ta classe renforce.*400 artéfacts/);
  });

  t('choix de techno (page) : un bouton d\'artéfacts éteint ne se conseille pas', () => {
    const fen = FENETRE.map(o => o.id === 12207 ? Object.assign({}, o, { bouton: o.bouton === 'gratuit' ? null : o.bouton }) : o)
      .concat([{ id: 12208, titre: 'Roctas : Extraction', texte: 'Augmente la production de cristal.', bouton: 'eteint' }]);
    const r = page(panneau().choixTechnoData(), fen).choixTechno();
    assert.ok(!r[5].top && !r[0].top, JSON.stringify(r));
    assert.equal(r.filter(x => x && x.top).length, 1);
  });

  t('choix de techno (page) : sans table publiée, rien n\'est posé, et rien ne se double au repeint', () => {
    assert.deepEqual(page(null).choixTechno(), [null, null, null, null, null]);
    const p = page(panneau().choixTechnoData());
    p.majSkin({ lfChoix: panneau().choixTechnoData() });
    assert.ok(p.choixTechno().every(x => x && x.n === 1), JSON.stringify(p.choixTechno()));
  });
};
