/* ENH-378 : demande de Wilfried (2026-12-06), « je ne comprends pas les
   rapports ». Le jeu colore les camps sans dire qui a gagné ni de quel côté
   est le joueur. La page pose sous chaque rapport de combat un bandeau qui le
   dit. Les rapports ci-dessous sont ceux de s284-fr du 05.12.2026, réduits à
   ce que le bandeau lit. Lancé par test/run.js. */
module.exports = ({ t, assert, runPage }) => {
  const MOI = { id: 104441, nom: 'OuiWi' };
  const joueur = (id, name, type = 'player') => ({ type, id, name });
  const flotte = (side, p, lieu, vaisseaux) => ({ side, player: p, spaceObject: { name: lieu, type: 'planet' },
    combatTechnologies: Object.entries(vaisseaux).map(([id, amount]) => ({ technologyId: +id, amount })) });
  const pertes = (def, att) => [{ side: 'defender', value: def }, { side: 'attacker', value: att }];
  const butin = (pc, m, c, d) => ({ percentage: pc, resources: [{ resource: 'metal', amount: m }, { resource: 'crystal', amount: c },
    { resource: 'deuterium', amount: d }, { resource: 'food', amount: 0 }] });
  const debris = (m, c, d) => ({ resources: [{ resource: 'metal', total: m }, { resource: 'crystal', total: c }, { resource: 'deuterium', total: d }] });

  // 14:39 : Oldgamer et ses Faucheurs rasent la flotte de D 90 13
  const RASEE = { coords: '1:90:13',
    fleets: [flotte('defender', joueur(104441, 'OuiWi'), 'D 90 13', { 202: 1313, 203: 890, 204: 791, 210: 1556 }),
      flotte('attacker', joueur(100444, 'Oldgamer'), 'Lune', { 218: 6189 })],
    result: { winner: 'attacker', loot: butin(50, 889900, 2677992, 298358), debris: debris(3949500, 3838200, 272400),
      totalValueOfUnitsLost: pertes(36779000, 0), moonCreation: { chance: 20 } } };
  // 14:24 : une sonde d'Oldgamer abattue au-dessus de la même planète
  const SONDE = { coords: '1:90:13',
    fleets: [flotte('defender', joueur(104441, 'OuiWi'), 'D 90 13', { 202: 1313, 210: 1556 }),
      flotte('attacker', joueur(100444, 'Oldgamer'), 'Lune', { 210: 1 })],
    result: { winner: 'defender', loot: butin(100, 0, 0, 0), debris: debris(0, 300, 0),
      totalValueOfUnitsLost: pertes(0, 1000), moonCreation: { chance: 0 } } };

  t('ENH-378 : flotte rasée en défense, butin pris : « Défaite », pertes, butin et débris en clair', () => {
    const r = runPage({ joueur: MOI, combats: [RASEE], search: '?page=ingame&component=messages' });
    const b = r.combats()[0];
    assert.ok(b, 'un bandeau est posé');
    assert.ok(b.avant, 'juste sous le titre du rapport');
    assert.match(b.cls, /cp-combat-defaite/);
    assert.match(b.titre, /^Défaite/);
    const l = b.lignes.join('\n');
    assert.match(l, /Tu défendais D 90 13 \[1:90:13\] contre Oldgamer/, l);
    assert.match(l, /Tes pertes : 36,8 M/, l);
    assert.match(l, /Oldgamer : aucune perte/, l);
    assert.match(l, /Pillé chez toi \(50 %\) : métal 889 900, cristal 2,7 M, deutérium 298 358/, l);
    assert.ok(!/nourriture/.test(l), 'une ressource à zéro ne se dit pas : ' + l);
    assert.match(l, /Débris : 8,1 M/, l);
    assert.match(l, /Chance de lune : 20 %/, l);
  });

  t('ENH-378 : une sonde ennemie abattue : « Victoire · espionnage repoussé »', () => {
    const r = runPage({ joueur: MOI, combats: [SONDE] });
    const b = r.combats()[0];
    assert.match(b.cls, /cp-combat-victoire/);
    assert.equal(b.titre, 'Victoire · espionnage repoussé');
    const l = b.lignes.join('\n');
    assert.match(l, /1 sonde d'Oldgamer abattue/, l);
    assert.match(l, /Tes pertes : aucune/, l);
    assert.ok(!/Pillé|Butin/.test(l), 'pas de butin quand le défenseur gagne : ' + l);
    assert.ok(!/lune/.test(l), 'pas de chance de lune à 0 % : ' + l);
  });

  t('ENH-378 : en attaque, la victoire dit le butin rapporté ; des sondes perdues disent leur sort', () => {
    const attaque = { coords: '1:91:7',
      fleets: [flotte('attacker', joueur(104441, 'OuiWi'), 'D 90 13', { 218: 50 }), flotte('defender', joueur(7, 'Cible'), 'Ferme', { 202: 5 })],
      result: { winner: 'attacker', loot: butin(75, 1e6, 0, 0), debris: debris(0, 0, 0), totalValueOfUnitsLost: pertes(20000, 0) } };
    const b = runPage({ joueur: MOI, combats: [attaque] }).combats()[0];
    assert.equal(b.titre, 'Victoire');
    const l = b.lignes.join('\n');
    assert.match(l, /Tu attaquais Ferme \[1:91:7\] de Cible/, l);
    assert.match(l, /Butin rapporté \(75 %\) : métal 1 M/, l);
    assert.ok(!/Débris/.test(l), 'pas de débris à zéro : ' + l);

    const sondes = { coords: '1:91:7',
      fleets: [flotte('attacker', joueur(104441, 'OuiWi'), 'D 90 13', { 210: 3 }), flotte('defender', joueur(7, 'Cible'), 'Ferme', { 401: 10 })],
      result: { winner: 'defender', totalValueOfUnitsLost: pertes(0, 3000) } };
    const d = runPage({ joueur: MOI, combats: [sondes] }).combats()[0];
    assert.match(d.cls, /cp-combat-defaite/);
    assert.equal(d.titre, 'Défaite · tes 3 sondes ont été abattues');
  });

  t('ENH-378 : combat d\'expédition sans vainqueur : « Match nul », à ton avantage ou non', () => {
    const pirates = (def, att) => ({ coords: '1:88:16',
      fleets: [flotte('defender', joueur(104441, 'OuiWi'), 'D 90 13', { 203: 829 }), flotte('attacker', joueur(99999, 'Pirates', 'npc'), '', { 204: 5 })],
      result: { winner: 'none', loot: butin(100, 0, 0, 0), debris: debris(0, 0, 0), totalValueOfUnitsLost: pertes(def, att) } });
    const r = runPage({ joueur: MOI, combats: [pirates(768000, 2365000), pirates(900000, 100000)] });
    const [a, b] = r.combats();
    assert.match(a.cls, /cp-combat-nul/);
    assert.equal(a.titre, 'Match nul · à ton avantage');
    assert.match(a.lignes.join('\n'), /Combat d'expédition \[1:88:16\] contre Pirates/, 'pas « tu défendais » la planète de départ');
    assert.match(a.lignes.join('\n'), /Tes pertes : 768 000 · Pirates : 2,4 M/);
    assert.equal(b.titre, 'Match nul · à ton désavantage');
  });

  t('ENH-378 : le joueur se reconnaît par son id, à défaut par son pseudo ; absent du combat, bandeau neutre', () => {
    const parNom = runPage({ joueur: { id: '', nom: 'OuiWi' }, combats: [SONDE] }).combats()[0];
    assert.equal(parNom.titre, 'Victoire · espionnage repoussé');
    // un autre compte sur le même poste : RASEE n'est pas son combat
    const autre = runPage({ joueur: { id: 555, nom: 'Autre' }, combats: [RASEE] }).combats()[0];
    assert.match(autre.cls, /cp-combat-neutre/);
    assert.equal(autre.titre, 'Victoire des attaquants (Oldgamer)');
    assert.match(autre.lignes.join('\n'), /OuiWi : 36,8 M · Oldgamer : aucune perte/);
    // l'id fait foi : un homonyme d'un autre univers n'est pas le joueur
    assert.match(runPage({ joueur: { id: 555, nom: 'OuiWi' }, combats: [RASEE] }).combats()[0].cls, /cp-combat-neutre/);
  });

  t('ENH-378 : liste et « Plus de détails », bandeau posé une seule fois, rien sans données lisibles', () => {
    const r = runPage({ joueur: MOI, combats: [Object.assign({ ou: 'detail' }, RASEE), { coords: '1:1:1', fleets: '{pas du json', result: '{}' },
      { coords: '1:1:1', fleets: RASEE.fleets }] });
    const [det, casse, sansResultat] = r.combats();
    assert.match(det.titre, /^Défaite/);
    assert.ok(det.avant, 'sous l\'en-tête du détail');
    assert.equal(casse, null, 'un attribut illisible ne pose rien');
    assert.equal(sansResultat, null, 'sans résultat, rien');
    r.secousse(); r.majSkin({});
    assert.equal(r.combats()[0].n, 1, 'pas de doublon après un nouveau dessin');
    assert.match(r.dataset.copilote, /combats=1/, 'le témoin compte les bandeaux posés');
  });
};
