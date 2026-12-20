/* ISS-650 : la page Chantier spatial ouverte par une carte de foreuses borne
   le nombre sur l'énergie que le jeu affiche, moins ce que la planète garde
   (satellites, prochaines mines). Lancé par test/run.js. */
module.exports = ({ t, assert, runPage }) => {
  // D 90 13 le 2026-12-19 : 116 d'énergie, 21 satellites à 18, la carte en voulait 6.
  const lien = (extra = '&cpgarde=378&cpe=50') => ({ planetId: '33701', tiles: [217], niveaux: { 217: { nombre: 35 } },
    search: '?page=ingame&component=shipyard&cp=33701&openTech=217&cpnombre=6' + extra, skin: {} });

  t('ISS-650 : énergie du jeu sous la garde, aucune foreuse remplie, l\'encart dit pourquoi', () => {
    const p = runPage({ ...lien(), energie: 116, champNombre: { valeur: '' } });
    p.detailArrive(217);
    assert.deepEqual(p.nombre(), { valeur: '', recus: [] }, 'le champ reste vide');
    assert.match(p.noteForeuses(), /Énergie du jeu 116, dont 378 à garder.*aucune foreuse, pas 6/, p.noteForeuses());
    assert.ok(/nombre=sans-energie/.test(p.dataset.copilote), p.dataset.copilote);
  });

  t('ISS-650 : énergie juste pour une partie, le nombre est réduit', () => {
    const p = runPage({ ...lien(), energie: 528, champNombre: { valeur: '' } });
    p.detailArrive(217);
    assert.deepEqual(p.nombre(), { valeur: '3', recus: ['input', 'change'] }, '(528 − 378) / 50 = 3');
    assert.match(p.noteForeuses(), /3 foreuses au plus, pas 6/);
  });

  t('ISS-650 : assez d\'énergie, les 6 foreuses de la carte, sans encart', () => {
    const p = runPage({ ...lien(), energie: 1000, champNombre: { valeur: '' } });
    p.detailArrive(217);
    assert.deepEqual(p.nombre(), { valeur: '6', recus: ['input', 'change'] });
    assert.equal(p.noteForeuses(), null);
  });

  t('ISS-650 : un lien de foreuses sans garde, ou une énergie illisible, ne remplit rien', () => {
    const sans = runPage({ ...lien(''), energie: 5000, champNombre: { valeur: '' } });
    sans.detailArrive(217);
    assert.deepEqual(sans.nombre(), { valeur: '', recus: [] }, 'lien sans cpgarde');
    const illisible = runPage({ ...lien(), champNombre: { valeur: '' } });
    illisible.detailArrive(217);
    assert.deepEqual(illisible.nombre(), { valeur: '', recus: [] }, 'pas d\'énergie dans la barre');
    assert.match(illisible.noteForeuses(), /illisible/);
  });
};
