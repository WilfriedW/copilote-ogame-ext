/* ENH-467 : un niveau du profil change les cartes. « Non » retire les cartes
   de la catégorie, sauf ce qui n'est jamais déclassé ; Raids ne porte que le
   pillage. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'poidsCat', 'niveauDuStyle', 'simulateDay', 'nextResearch', 'regleActive', 'catActe', 'PROFILS'];
  const charge = (profil, mod) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.profil = Object.assign({ style: 'mineur', classe: '', activite: 'actif', focus: [], points: {}, set: true }, profil);
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };
  const actes = g => g.simulateDay().sessions.flatMap(x => x.acts);

  t('ENH-467 : Raids ne porte que le pillage, « Non » pour un mineur', () => {
    const g = charge();
    assert.deepEqual(g.PROFILS.focus.raids.cats, ['raid']);
    assert.equal(g.niveauDuStyle('raids'), 0, 'mineur');
    assert.equal(g.poidsCat('cargo'), 2, 'ses transporteurs et convois gardent leur poids');
    assert.equal(charge({ style: 'raideur' }).niveauDuStyle('raids'), 3, 'un raideur, à fond');
  });

  t('ENH-467 : Mines sur « Non » retire les chantiers de mines du plan', () => {
    const MINES = ['metal', 'crystal', 'deut'];
    const avant = actes(charge()).filter(a => a.kind === 'b' && MINES.includes(a.k));
    assert.ok(avant.length > 0, 'le décor propose des mines');
    /* Au plafond, le stock se dépense sur le plus gros chantier payable,
       mine comprise : le stock plein n'est jamais retiré. */
    const apres = actes(charge({ focus: ['mines'], points: { mines: 0 } })).filter(a => a.kind === 'b' && MINES.includes(a.k) && !/plafond/.test(a.why));
    assert.deepEqual(apres.map(a => a.what), [], 'plus aucune');
  });

  t('ENH-467 : « Non » ne fait jamais taire l\'énergie ni le stock plein', () => {
    const g = charge({ focus: ['mines', 'stock'], points: { mines: 0, stock: 0 } });
    assert.equal(g.poidsCat('mines'), 0); assert.equal(g.poidsCat('stock'), 0);
    for (const id of ['RES_ENERGY_NEGATIVE', 'RES_STORAGE_FULL', 'RES_STORAGE_SOON', 'RES_ENERGY_SATS_TEMP'])
      assert.ok(g.regleActive(id), id);
    assert.ok(!g.regleActive('RES_MINE_BALANCE'), 'un conseil de mines, lui, se tait');
  });

  t('ENH-467 : Recherche sur « Non » retire les recherches du plan', () => {
    const g = charge({ focus: ['recherche'], points: { recherche: 0 } });
    const cats = g.nextResearch().list.map(r => g.catActe({ kind: 't', k: r.k }));
    assert.ok(!cats.some(c => c === 'techeco' || c === 'techdef'), cats.join(','));
    assert.ok(charge().nextResearch().list.length > 0, 'sans réglage, la feuille de route sort');
  });

  t('ENH-467 : une défense que le style met à 0 ne sort plus', () => {
    const def = g => actes(g).filter(a => a.kind === 'def');
    const raideur = charge({ style: 'raideur' }, s => { s.settings.defModele = 'framework'; });
    assert.equal(raideur.poidsCat('def'), 0);
    assert.deepEqual(def(raideur).map(a => a.what), []);
  });
};
