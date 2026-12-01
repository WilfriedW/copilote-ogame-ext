/* ENH-275 : sur la page Défense, l'encart sous le coût parle du lot que le
   modèle demande encore, et propose de le faire livrer, depuis une planète
   ou plusieurs. Lancé par test/run.js. */
module.exports = ({ t, assert, app, relie, runPage }) => {
  /* ---------- le panneau publie le lot ---------- */

  /** La mère, défense lue, la technologie du mélange de début de partie. */
  const defendue = defs => app(s => {
    relie(s);
    Object.assign(s.tech, { laser: 6, energy: 6, ion: 4, shielding: 6, weapons: 3 });
    s.planets[0].b.shipyard = 6;
    s.planets[0].defs = defs;
    s.planets[0].def = Object.values(defs).reduce((a, n) => a + n, 0);
  });

  t('ENH-275 : le panneau publie, par case du jeu, le lot qui manque au modèle', () => {
    const g = defendue({ rl: 20, hl: 20 });
    const d = g.defPlan(g.S.planets[0]);
    const lot = g.gameSkin([]).defLot['33601'];
    assert.ok(lot, 'la mère a un manque : ' + JSON.stringify(g.gameSkin([]).defLot));
    assert.equal(lot.nom, d.nom);
    const rl = d.lignes.find(l => l.k === 'rl'), hl = d.lignes.find(l => l.k === 'hl');
    assert.deepEqual(lot.cases['401'], { n: rl.manque, cible: rl.cible, au: 20 }, 'lanceurs, case 401');
    assert.deepEqual(lot.cases['403'], { n: hl.manque, cible: hl.cible, au: 20 }, 'laser lourd, case 403');
  });

  t('ENH-275 : la file compte, et une pièce bloquée ou tenue n\'est pas publiée', () => {
    const g = app(s => {
      relie(s);
      s.planets[0].defs = { rl: 5 }; s.planets[0].def = 5;
      s.timers = [{ kind: 'x', k: 'shipyard', queue: 'shipyard', pid: 'mere', end: Date.now() + 3600e3, manual: true, ships: { rl: 10 } }];
    });
    const lot = g.gameSkin([]).defLot['33601'];
    const rl = g.defPlan(g.S.planets[0]).lignes.find(l => l.k === 'rl');
    assert.equal(lot.cases['401'].au, 15, '5 au sol + 10 en file');
    assert.equal(lot.cases['401'].n, rl.cible - 15);
    // sans technologie, le laser lourd est bloqué : le jeu refuserait le lot
    assert.ok(!lot.cases['403'], JSON.stringify(lot.cases));
    const tenu = defendue({ rl: 100000, ll: 100000, hl: 100000, gc: 100000, ic: 100000, pt: 100000 });
    assert.equal(tenu.gameSkin([]).defLot['33601'], undefined, 'rien ne manque : rien à publier');
  });

  /* ---------- la page Défense ---------- */

  const ICI = '33657643';
  // Artillerie laser lourde : 6 000 métal, 2 000 cristal l'unité
  const LOURD = [['resource metal icon sufficient tooltip js_hideTipOnMobile', 6000],
    ['resource crystal icon sufficient tooltip js_hideTipOnMobile', 2000]];
  const LOT = { [ICI]: { nom: 'Framework', cases: { 403: { n: 180, cible: 200, au: 20 } } } };
  const donneuse = (n, st, lc, o = {}) => ({ n, st, lc, sc: 0, sec: [600, 900], f: [0, 0], cp: '336' + n.length, vers: '1:142:8', mission: 3, ...o });
  const SKIN = { hints: {}, rates: { [ICI]: [12000, 6000, 3000] }, lean: false, cargo: [25000, 5000], defLot: LOT };
  const defensePage = (skin, o = {}) => {
    const r = runPage({ planetId: ICI, skin, search: '?page=ingame&component=defenses', tiles: [403],
      niveaux: { 403: { nombre: 20 } }, stock: [100000, 50000, 0], ...o });
    r.detailArrive(o.tech || 403, LOURD);
    return r;
  };
  t('ENH-275 : la case ouverte dit le lot du modèle et son coût', () => {
    const r = defensePage(SKIN).read();
    // 180 × 6 000 = 1,08 M métal, 180 × 2 000 = 360 K cristal
    assert.ok(/^180 à construire pour 200 · 1\.1M métal, 360K cristal$/m.test(r.eta), r.eta);
    // il manque 980 000 métal à 12 000/h et 310 000 cristal à 6 000/h : 81h40
    assert.ok(/^Modèle Framework : 20 au sol ou en file, 200 visés$/.test(defensePage(SKIN).read().etaTitres || ''), 'le modèle se lit au survol');
    assert.ok(/^Payable dans 3j 9h 40m$|^Payable dans 81h 40m$/m.test(r.eta), r.eta);
  });

  t('ENH-275 : l\'encart d\'un lot se cale au pied du panneau, loin de la saisie et de Construire', () => {
    const e = defensePage(SKIN, { champNombre: { valeur: '' } }).encart();
    assert.equal(e.parent, 'technologydetails', 'dans le panneau entier, pas dans la colonne du coût');
    assert.equal(e.pied, '1', 'posé en bas, il grandit vers le haut');
    assert.equal(e.suivant, null, 'après la description');
    // une pièce seule (rien ne manque au modèle) garde sa place, au-dessus du coût
    const seule = defensePage({ ...SKIN, defLot: {} }, { stock: [0, 0, 0] }).encart();
    assert.equal(seule.pied, undefined);
    assert.equal(seule.suivant, 'costs');
  });

  t('ENH-275 : une planète qui couvre le lot le livre, charge du lot pré-remplie', () => {
    const skin = { ...SKIN, donors: { [ICI]: [donneuse('Caribou', [2e6, 1e6, 1e5], 60)] } };
    const r = defensePage(skin).read();
    assert.ok(/^ou livré en 10m depuis Caribou$/m.test(r.eta), r.eta);
    // 980 000 + 310 000 = 1 290 000 : 52 grands transporteurs
    assert.ok(/[?&]cpcharge=980000-310000-0(&|$)/.test(r.etaLink), r.etaLink);
    assert.ok(/am203=52(&|$)/.test(r.etaLink), r.etaLink);
    assert.equal(r.etaLinkText, '→ Livrer · 52 GT', 'le coût est déjà dit au-dessus : le bouton reste court');
    assert.ok(!/cpprio=/.test(r.etaLink), 'une défense se compte : pas de priorité de niveau');
    assert.ok(!/component=defenses/.test(r.etaLink), 'le lien prépare la flotte, rien d\'autre');
  });

  t('ENH-275 : personne ne couvre seul, la livraison se partage, un bouton par planète', () => {
    const skin = { ...SKIN, donors: { [ICI]: [
      donneuse('Lointaine', [700000, 400000, 1e5], 60, { sec: [1800, 2400], cp: '33602' }),
      donneuse('Proche', [500000, 0, 1e5], 60, { cp: '33603' }),
      // sans transporteur à quai : la flotte de base servirait deux fois
      donneuse('Vide', [900000, 900000, 9e6], 60, { base: 'Mère', out: [100, 100], mission: 4, cp: '33604' })
    ] } };
    const r = defensePage(skin);
    const v = r.read();
    assert.ok(/^ou livré en 30m depuis Lointaine \+ Proche$/m.test(v.eta), v.eta);
    const det = r.liens();
    assert.equal(det.length, 2, JSON.stringify(det));
    // celle qui donne le plus d'abord, même plus loin ; la suivante, le reste
    assert.ok(/cp=33602/.test(det[0].href) && /cpcharge=700000-310000-0(&|$)/.test(det[0].href), det[0].href);
    assert.ok(/cp=33603/.test(det[1].href) && /cpcharge=280000-0-0(&|$)/.test(det[1].href), det[1].href);
    assert.equal(det[1].txt, 'Proche', 'le nom seul : la flotte et la charge se lisent au survol');
    assert.ok(/^→ Livrer depuis$/m.test(v.eta), 'une seule étiquette devant les planètes : ' + v.eta);
    assert.ok(/12 GT/.test(det[1].titre), det[1].titre);
    assert.ok(/^Livrer 280.000 métal depuis Proche/.test(det[1].titre), det[1].titre);
    assert.ok(det.every(x => /mission=3/.test(x.href)));
  });

  t('ENH-275 : le partage prend le moins de planètes possible', () => {
    // sept planètes à la même distance : la plus fournie couvre presque tout
    const petites = [1, 2, 3, 4, 5, 6].map(i => donneuse('P' + i, [60000, 20000, 1e5], 10, { cp: '3360' + i }));
    const skin = { ...SKIN, donors: { [ICI]: [...petites, donneuse('Grosse', [950000, 300000, 1e5], 60, { cp: '33690' })] } };
    const r = defensePage(skin);
    const det = r.liens();
    assert.equal(det.length, 2, det.map(x => x.txt).join(' | '));
    assert.ok(/cp=33690/.test(det[0].href), 'la grosse d\'abord');
    const trois = defensePage({ ...SKIN, donors: { [ICI]: petites.slice(0, 3).map(x => ({ ...x, lc: 60, st: [400000, 120000, 1e5] })) } });
    assert.ok(/^ou livré en 10m depuis 3 planètes$/m.test(trois.read().eta), 'au-delà de deux, la phrase compte : ' + trois.read().eta);
  });

  t('ENH-275 : un partage qui ne couvre pas tout le dit', () => {
    const skin = { ...SKIN, donors: { [ICI]: [donneuse('Proche', [500000, 0, 1e5], 60)] } };
    const v = defensePage(skin).read();
    assert.ok(/^livrable en partie depuis Proche \(il manquerait encore 480K métal, 310K cristal\)$/m.test(v.eta), v.eta);
  });

  t('ENH-275 : le deutérium du vol reste au sol, la soute borne la part', () => {
    // 2 GT seulement, chacun brûle 1 000 deut. : 48 000 de charge au plus
    const skin = { ...SKIN, donors: { [ICI]: [donneuse('Proche', [500000, 0, 1e5], 2, { f: [1000, 0] })] } };
    const det = defensePage(skin).liens();
    assert.equal(det.length, 1);
    assert.ok(/cpcharge=48000-0-0(&|$)/.test(det[0].href) && /am203=2(&|$)/.test(det[0].href), det[0].href);
  });

  t('ENH-275 : lot tenu ou autre page, l\'encart reste celui d\'une pièce', () => {
    const r = defensePage({ ...SKIN, defLot: {} }).read();
    assert.ok(!/à construire/.test(r.eta || ''), r.eta);
    const ailleurs = runPage({ planetId: ICI, skin: SKIN, search: '?page=ingame&component=shipyard', tiles: [403],
      niveaux: { 403: { nombre: 20 } }, stock: [0, 0, 0] });
    ailleurs.detailArrive(403, LOURD);
    assert.ok(!/à construire/.test(ailleurs.read().eta || ''), 'le lot ne vaut que sur la page Défense');
  });

  t('ENH-275 : le lot payable se dit, sans livraison', () => {
    const v = defensePage(SKIN, { stock: [2e6, 1e6, 0] }).read();
    assert.ok(/^Lot payable maintenant$/m.test(v.eta), v.eta);
    assert.ok(!/livr/i.test(v.eta), v.eta);
  });
  /* ---------- ENH-311 : le lot voyage avec sa livraison ---------- */

  t('ENH-311 : le lien de livraison d\'un lot porte le lot, seule ou partagée', () => {
    const seule = defensePage({ ...SKIN, donors: { [ICI]: [donneuse('Caribou', [2e6, 1e6, 1e5], 60)] } }).read();
    assert.ok(new RegExp('[?&]cplot=' + ICI + '-403-180(&|$)').test(seule.etaLink), seule.etaLink);
    const parts = defensePage({ ...SKIN, donors: { [ICI]: [
      donneuse('Lointaine', [700000, 400000, 1e5], 60, { sec: [1800, 2400], cp: '33602' }),
      donneuse('Proche', [500000, 0, 1e5], 60, { cp: '33603' })] } }).liens();
    assert.equal(parts.length, 2);
    assert.ok(parts.every(x => new RegExp('[?&]cplot=' + ICI + '-403-180(&|$)').test(x.href)), parts.map(x => x.href).join('\n'));
    // une pièce seule n'est pas un lot : rien à porter
    const piece = defensePage({ ...SKIN, defLot: {}, donors: { [ICI]: [donneuse('Caribou', [2e6, 1e6, 1e5], 60)] } }, { stock: [0, 0, 0] }).read();
    assert.ok(piece.etaLink && !/cplot=/.test(piece.etaLink), piece.etaLink);
  });

  const FLOTTE_LOT = '?page=ingame&component=fleetdispatch&cp=33601&galaxy=1&system=142&position=8&type=1&mission=3&am203=52&cpcharge=980000-310000-0&cplot=' + ICI + '-403-180';
  t('ENH-311 : la page Flotte ouverte par la livraison d\'un lot le dépose pour le panneau, une fois', () => {
    const r = runPage({ search: FLOTTE_LOT, chargeFlotte: { visibles: true } });
    r.secousse();
    const l = r.ecrit().livAsk;
    assert.equal(l.length, 1, JSON.stringify(l));
    assert.deepEqual({ gid: l[0].gid, tech: l[0].tech, n: l[0].n }, { gid: ICI, tech: 403, n: 180 });
    assert.ok(l[0].at > 0);
    r.secousse();
    assert.equal(r.ecrit().livAsk.length, 1, 'rien de réécrit au battement suivant');
    assert.equal(r.ecrit().prioAsk, undefined, 'un lot ne pose pas de priorité');
    const tordu = runPage({ search: FLOTTE_LOT.replace(/cplot=.*/, 'cplot=1-<b>-3'), chargeFlotte: { visibles: true } });
    assert.equal(tordu.ecrit().livAsk, undefined);
  });
};
