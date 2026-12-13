/* ENH-568 : choix de Wilfried (2026-12-13, maquette C). Cinq livraisons dont
   quatre vers la même planète donnaient cinq traits qui se croisent. Les
   planètes se parlent par étiquettes à la couleur de la destination ; le
   trait ne se montre qu'au survol. Lancé par test/run.js. */
module.exports = ({ t, assert, runPage }) => {
  const H = 3600e3;
  const liv = (deGid, pour) => ({ de: 'x', deGid, cargo: [300000, 0, 0], arrivee: Date.now() + H, heure: '21:40', pour: pour || 'Nanites 4' });
  const tuile = (id, nom, i) => ({ id, nom, coords: '1:1:' + i, rect: { left: 10, right: 160, top: 20 + 50 * i, bottom: 70 + 50 * i, width: 150, height: 50 } });
  const TUILES = [tuile('101', 'HQ 88 4', 0), tuile('102', 'C 88 1', 1), tuile('103', 'C 90 1', 2), tuile('104', 'C 90 3', 3), tuile('105', 'D 92 11', 4)];
  const SKIN = { livs: { '102': [liv('101'), liv('104', 'Usine de robots 12')], '103': [liv('105')] } };

  t('ENH-568 : la planète qui envoie porte une étiquette vers sa destination, à sa couleur', () => {
    const r = runPage({ skin: SKIN, planetId: '101', planetes: TUILES });
    const e = r.etiquettesLiv();
    assert.deepEqual(Object.keys(e).sort(), ['101', '104', '105'], JSON.stringify(e));
    assert.equal(e['101'].length, 1);
    assert.equal(e['101'][0].a, '102');
    assert.match(e['101'][0].txt, /→ C 88 1$/);
    assert.match(e['101'][0].titre, /Livraison en cours pour Nanites 4/);
    assert.match(e['104'][0].titre, /Usine de robots 12/, 'l\'infobulle dit sa propre livraison');
    const p = r.pastillesLiv();
    assert.deepEqual(Object.keys(p).sort(), ['102', '103']);
    assert.equal(p['102'].txt, '⬇ 2 livraisons');
    assert.equal(p['103'].txt, '⬇ 1 livraison');
    assert.ok(p['102'].cadre && p['103'].cadre, 'la tuile qui reçoit porte un cadre');
    assert.ok(p['102'].rc && p['103'].rc && p['102'].rc !== p['103'].rc, 'deux destinations, deux couleurs');
    assert.equal(e['101'][0].rc, p['102'].rc, 'l\'étiquette prend la couleur de sa destination');
    assert.equal(e['105'][0].rc, p['103'].rc);
    assert.deepEqual(r.nomsPlanetes(), ['HQ 88 4', 'C 88 1', 'C 90 1', 'C 90 3', 'D 92 11'], 'les noms relus ne changent pas');
    // reposé sans doublon
    r.secousse(); r.majSkin(SKIN);
    assert.equal(r.etiquettesLiv()['101'].length, 1);
  });

  t('ENH-568 : le trait ne se montre qu\'au survol', () => {
    const r = runPage({ skin: SKIN, planetId: '101', planetes: TUILES });
    const s = r.survolLiv('101', '102');
    assert.deepEqual(s.avant, [], 'caché au repos');
    assert.deepEqual(s.pendant, ['101>102'], 'son seul trait au survol de l\'étiquette');
    assert.deepEqual(s.apres, [], 'caché en partant');
    assert.deepEqual(r.survolLiv(null, '102').pendant.sort(), ['101>102', '104>102'], 'tous ses traits au survol de la pastille');
  });

  t('ENH-568 : étiquettes, pastille et cadre partent avec la livraison', () => {
    const r = runPage({ skin: SKIN, planetId: '101', planetes: TUILES });
    r.majSkin({ livs: { '103': [liv('105')] } });
    assert.deepEqual(Object.keys(r.etiquettesLiv()), ['105']);
    assert.deepEqual(Object.keys(r.pastillesLiv()), ['103']);
    r.majSkin({});
    assert.deepEqual(r.etiquettesLiv(), {});
    assert.deepEqual(r.pastillesLiv(), {});
  });

  /* ISS-578 : sur la vraie liste (capture de Wilfried, 2026-12-13), la pastille
     posée en haut à droite recouvrait le nom de la planète. Elle se pose en bas,
     comme les étiquettes ; une planète qui reçoit et envoie empile ses
     étiquettes au-dessus de la pastille. Le faux DOM ne mesure rien : on lit
     la feuille de style. */
  t('ISS-578 : la pastille se pose en bas de la tuile, jamais sur le nom', () => {
    const css = runPage({ skin: SKIN, planetId: '101', planetes: TUILES }).styleTxt;
    const regle = sel => { const i = css.indexOf(sel + '{'); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };
    const p = regle('#planetList .smallplanet .cp-liv[data-trait]');
    assert.ok(p, 'la règle de la pastille existe');
    assert.match(p, /bottom:3px/, p);
    assert.match(p, /top:auto/, p);
    const e = regle('#planetList .smallplanet:has(.cp-liv[data-trait]) .cp-liv-envs');
    assert.match(e, /bottom:2[0-9]px/, 'les étiquettes montent au-dessus de la pastille : ' + e);
  });
};
