/* ENH-568, présentation revue par ENH-690 (maquette A, 2026-12-22). Cinq livraisons dont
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
    assert.match(e['101'][0].txt, /^C 88 1$/);
    assert.match(e['101'][0].titre, /Livraison en cours pour Nanites 4/);
    assert.match(e['104'][0].titre, /Usine de robots 12/, 'l\'infobulle dit sa propre livraison');
    const p = r.pastillesLiv();
    assert.deepEqual(Object.keys(p).sort(), ['102', '103']);
    assert.equal(p['102'].txt, '↙ 2');
    assert.equal(p['103'].txt, '↙ 1');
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

  t('ENH-568 : étiquettes et compte des arrivées partent avec la livraison', () => {
    const r = runPage({ skin: SKIN, planetId: '101', planetes: TUILES });
    r.majSkin({ livs: { '103': [liv('105')] } });
    assert.deepEqual(Object.keys(r.etiquettesLiv()), ['105']);
    assert.deepEqual(Object.keys(r.pastillesLiv()), ['103']);
    r.majSkin({});
    assert.deepEqual(r.etiquettesLiv(), {});
    assert.deepEqual(r.pastillesLiv(), {});
  });

  /* ENH-690 : sur la vraie liste, les bulles empilées cachaient les coordonnées
     et débordaient sur la tuile voisine. Le faux DOM ne mesure rien : on lit
     la feuille de style. */
  t('ENH-690 : départs et arrivées tiennent sur une ligne en bas de la tuile, sans bulle ni cadre', () => {
    const css = runPage({ skin: SKIN, planetId: '101', planetes: TUILES }).styleTxt;
    const regle = sel => { const i = css.indexOf(sel + '{'); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };
    const p = regle('#planetList .smallplanet .cp-liv[data-trait]'), e = regle('#planetList .smallplanet .cp-liv-envs');
    for (const [nom, r] of [['arrivées', p], ['départs', e]]) {
      assert.match(r, /bottom:4px/, nom + ' : ' + r);
      assert.ok(!/column|background|border/.test(r), nom + ' : ' + r);
    }
    assert.match(e, /white-space:nowrap/);
    assert.match(e, /overflow:hidden/, 'un nom long se coupe, il ne déborde pas');
    assert.match(regle('#planetList .smallplanet:has(.cp-liv[data-trait]) .cp-liv-envs'), /right:2\dpx/, 'les départs laissent sa place au compte');
    assert.ok(!css.includes('cp-liv-recoit'), 'plus de cadre sur la tuile qui reçoit');
  });

  t('ENH-690 : au-delà de deux destinations, « +N » dit le reste et montre ses traits', () => {
    const r = runPage({ skin: { livs: { '102': [liv('101')], '103': [liv('101')], '104': [liv('101')], '105': [liv('101')] } }, planetId: '101', planetes: TUILES });
    const e = r.etiquettesLiv()['101'];
    assert.deepEqual(e.map(x => x.txt), ['C 88 1', 'C 90 1', '+2']);
    assert.match(e[2].titre, /vers C 90 3[^]*vers D 92 11/, e[2].titre);
    assert.ok(!e[2].titre.includes('C 88 1'), 'les noms déjà écrits n\'y sont pas');
    assert.deepEqual(r.survolLiv('101', undefined).pendant.sort(), ['101>104', '101>105']);
  });
};
