/* ENH-678, demande de Wilfried (2026-12-21) : Maintenant, Conseils et
   Sécurité en une seule page, et « pas de l'information pour avoir de
   l'information ». Ces vérifications gardent les deux promesses : rien ne se
   dit deux fois, et rien ne se dit qui ne serve à jouer.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const pagePlan = require('./page-lue');
  const W = ['S', 'VIEWS', 'REFRESH', 'simulateDay', 'aFaire', 'conseilUtile', 'fleetsavePlan', 'missionPage', 'dailyMissions', 'nuitCle', 'poseRappel', 'ignKey', 'formatTime', 'prevuCompte'];
  const H = 3600e3;
  const charge = (mod, now) => {
    const s = fixtureState(), at = now == null ? SOIR : now;
    s.planets.forEach(p => { p.stock.at = at; });
    if (mod) mod(s, at);
    return loadApp(s, at, W);
  };
  /* Trois planètes, dont une où se mettre à l'abri. */
  const TROIS = s => {
    s.planets[0].ships = { lc: 30, sc: 2 };
    s.planets[0].stock = { m: 9e5, c: 5e5, d: 3e5, at: SOIR };
    s.planets.push({ id: 'pout', name: 'Poutinia', coords: '1:300:8', tmax: 40, b: { ...s.planets[1].b, smetal: 9, scrystal: 9, sdeut: 9 }, sats: 0, ships: {}, shipsAt: 0, stock: { m: 0, c: 0, d: 0, at: SOIR } });
    s.planets[1].b = { ...s.planets[1].b, smetal: 9, scrystal: 9, sdeut: 9 };
  };
  const abris = g => { const fs = g.fleetsavePlan(SOIR); return fs ? [fs].concat(fs.rest) : []; };

  /* ---------- ce qui mérite d'être lu ---------- */
  const L = o => Object.assign({ regle: 'RES_ENERGY_NEGATIVE', niveau: 'important', pid: 'mere', vars: {}, action: 'Centrale 9', cost: [9e12, 0, 0] }, o);

  t('ENH-678 : un conseil se montre s\'il se fait, ou s\'il se prépare et compte', () => {
    const g = charge();
    assert.equal(g.conseilUtile(L()), true, 'important, à préparer');
    assert.equal(g.conseilUtile(L({ niveau: 'conseil' })), false, 'simple conseil, impayable');
    assert.equal(g.conseilUtile(L({ niveau: 'conseil', cost: [1, 0, 0] })), true, 'simple conseil, faisable tout de suite');
    assert.equal(g.conseilUtile(L({ niveau: 'conseil', cost: [1, 0, 0], retarde: { h: 2 } })), false, 'faisable, mais il retarderait la cible');
  });

  t('ENH-678 : ce qui se lit déjà ailleurs, ou que le plan applique seul, ne se redit pas', () => {
    const g = charge();
    assert.equal(g.conseilUtile(L({ enCours: { what: 'Centrale 9', end: SOIR + H } })), false, 'En cours le dit');
    assert.equal(g.conseilUtile(L({ regle: 'INST_QUEUE_EMPTY' })), false, 'En attente dit ce qui remplira la file');
    assert.equal(g.conseilUtile(L({ action: 'Attendre que la population monte', cost: null, vars: { attendre: true } })), false, 'attendre n\'est pas un conseil');
    assert.equal(g.conseilUtile(L({ regle: 'RES_MINE_BALANCE', cost: [1, 0, 0] })), false, 'dansPlan: false de rules.json');
  });

  t('ENH-678 : les règles tues par `dansPlan` gardent leur place dans la météo', () => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8')).regles;
    const tues = r.filter(x => x.dansPlan === false);
    assert.ok(tues.length > 0, 'préalable');
    for (const x of tues) assert.ok(x.id && x.niveau !== 'critique', x.id + ' : une règle critique ne se tait pas');
  });

  /* ---------- rien deux fois ---------- */
  t('ENH-678 : aucune carte, aucun conseil n\'est écrit deux fois', () => {
    for (const nuit of [false, true]) {
      const h = pagePlan(charge(s => { TROIS(s); s.day.night = nuit; })).tout;
      for (const re of [/data-ck="([^"]+)"/g, /data-ign="([^"]+)"/g]) {
        const l = [...h.matchAll(re)].map(m => m[1]);
        assert.equal(new Set(l).size, l.length, l.filter((x, i) => l.indexOf(x) !== i).join(' | '));
      }
    }
  });

  t('ENH-678 : une flotte lue dans le jeu ne se lit que dans Flottes en vol', () => {
    const minuteur = s => { s.timers = [{ id: 'f1', kind: 'x', k: 'fleet', label: 'Retour (transport)', end: SOIR + H }]; };
    const vol = { id: '7', mission: 3, ret: true, arrival: Math.round((SOIR + H) / 1000), camp: 'own', hostile: false, origin: '1:142:8', dest: '1:142:6', originName: '', destName: '', ships: { lc: 3 }, cargo: null };
    assert.match(pagePlan(charge(minuteur)).tout, /Retour \(transport\)/, 'saisie à la main, sans vol lu : elle reste dite');
    const g = charge(s => { minuteur(s); s.moves = [vol]; });
    assert.ok(!/Retour \(transport\)/.test(pagePlan(g).tout), 'pas deux fois');
    assert.match(g.html().tdVols, /Flottes en vol <span class="note">1</);
  });

  t('ENH-678 : une attente hors de portée du plan porte une date lisible, ou « > 24 h »', () => {
    const g = charge(s => { s.prio = [{ kind: 'b', pid: 'mere', k: 'metal', lvl: 34 }, { kind: 'b', pid: 'colo', k: 'nanite', lvl: 9 }];
      s.planets.forEach(p => { p.stock = { m: 0, c: 0, d: 0, at: SOIR }; }); });
    const loin = g.simulateDay().sessions[0].waits.filter(w => w.fin && w.fin.statut === 'jamais');
    assert.ok(loin.length, 'préalable : une attente que le plan ne date pas');
    assert.ok(!/NaN|Infinity|Invalid/.test(pagePlan(g).tout));
  });

  /* ---------- la mise à l'abri ---------- */
  t('ENH-678 : la page ne nomme qu\'une destination de mise à l\'abri par planète, celle du plan', () => {
    const g = charge(s => { TROIS(s); s.day.night = true; }), h = pagePlan(g), l = abris(g);
    assert.ok(l.length, 'préalable : une mise à l\'abri');
    for (const x of l) {
      const vus = [...h.planete(x.from.name).matchAll(/data-ck="securite:fleetsave-nuit:[^:]+:([\d-]+)"/g)].map(m => m[1].replace(/-/g, ':'));
      assert.deepEqual(vus, [x.dest], x.from.name);
    }
    assert.ok(g.html().tdSoir.includes(`${l.length} planète${l.length > 1 ? 's' : ''} à mettre à l'abri`), g.html().tdSoir);
  });

  t('ENH-678 : la flotte ne se réfugie pas sur une planète attaquée, sauf s\'il n\'y en a pas d\'autre', () => {
    const vers = mod => abris(charge(s => { TROIS(s); if (mod) mod(s); })).find(x => x.from.id === 'mere').dest;
    const attaque = dest => ({ id: '9' + dest, mission: 1, ret: false, arrival: Math.round((SOIR + 2 * H) / 1000), camp: 'hostile', hostile: true, origin: '5:5:5', dest, originName: 'Méchant', destName: '', ships: {}, cargo: null });
    const calme = vers();
    const autre = vers(s => { s.moves = [attaque(calme)]; });
    assert.notEqual(autre, calme, 'elle va ailleurs');
    assert.ok(vers(s => { s.moves = [attaque('1:142:6'), attaque('1:300:8')]; }), 'toutes visées : le plan en propose une quand même');
  });

  t('ENH-678 : le bandeau du soir a son « Vu » tant que le rappel sonne, et se tait quand le joueur a coupé la nuit', () => {
    const jour = new Date(2026, 0, 15, 14, 0, 0).getTime(), g = charge(null, jour);
    pagePlan(g);
    assert.equal(g.html().tdSoir || '', '', 'le jour, rien');
    const n = charge(s => { TROIS(s); });
    n.poseRappel({ at: SOIR - 60e3 });
    pagePlan(n);
    assert.match(n.html().tdSoir, /data-fsvu="1"/);
    const coupee = charge(s => { TROIS(s); s.day.night = false; });
    coupee.S.day.nuitCoupee = coupee.nuitCle(SOIR);
    coupee.poseRappel({ at: SOIR - 60e3 });
    pagePlan(coupee);
    assert.equal(coupee.html().tdSoir || '', '', 'la nuit coupée à la main');
  });

  /* ---------- où se lit une information ---------- */
  t('ENH-678 : une limite se lit sur la page où elle sert', () => {
    const g = charge();
    assert.equal(g.missionPage({ id: 'expomax' }), 'expedition');
    assert.equal(g.missionPage({ id: 'expo-trouves:12' }), 'expedition');
    assert.equal(g.missionPage({ id: 'colomax' }), 'colonie');
    assert.equal(g.missionPage({ id: 'fleetslots' }), '');
    assert.equal(g.missionPage({ id: 'night' }), 'plan');
    assert.ok(g.dailyMissions().some(m => m.id === 'expomax'), 'préalable : la limite d\'expédition existe');
    assert.ok(!/expédition/i.test(pagePlan(g).empire), 'elle ne se lit pas dans Plan');
  });

  /* ---------- un relevé trop vieux ---------- */
  t('ENH-678 : relevé périmé, la page demande une actualisation et ne propose rien d\'autre', () => {
    const s = fixtureState();
    TROIS(s);
    s.host = 's1-fr.ogame.gameforge.com';
    s.prio = [{ kind: 'b', pid: 'mere', k: 'metal', lvl: 20 }];
    s.planets.forEach((p, i) => { p.gid = String(101 + i); p.def = 0; p.stock.at = SOIR - 5 * H; });
    const g = loadApp(s, SOIR, W, null, true);
    g.VIEWS.today(); g.REFRESH.today();
    const h = g.html();
    assert.match(h.tdNow, /Actualisation nécessaire/);
    for (const id of ['tdSoir', 'tdPrios', 'tdVols', 'tdCote']) assert.equal(h[id] || '', '', id);
    assert.ok(!/data-prep|data-launch/.test(h.tdNow));
  });

  /* ---------- le résumé d'une planète repliée ---------- */
  t('ENH-678 : repliée, une planète dit ses gestes, ce qu\'elle attend et ce qui tourne', () => {
    const g = charge(s => { s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR }; s.timers = [{ id: 'b1', kind: 'b', pid: 'mere', k: 'metal', lvl: 15, end: SOIR + 3 * H }]; });
    const h = pagePlan(g), tete = nom => lu(h.planete(nom).split('</summary>')[0]);
    assert.match(tete('Colonie'), /attend [^<]+ \([^)]*\d\d:\d\d\)/);
    assert.match(tete('Planète mère'), /1 en cours/);
  });
  t('la ligne d\'état d\'une planète repliée commence par une majuscule', () => {
    const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'panel.css'), 'utf8');
    // ::first-letter ne s'applique qu'à un bloc : les deux règles vont ensemble.
    assert.match(css, /\.pl-sous>span\{display:block\}/);
    assert.match(css, /\.pl-sous>span::first-letter\{text-transform:uppercase\}/);
    const h = pagePlan(charge());
    assert.ok(h.lignes.length && h.lignes.every(x => /<div class="pl-sous">(<b>[^<]*<\/b>)*(<span>|<\/div>)/.test(x)), 'la phrase est dans son propre span');
  });
};
