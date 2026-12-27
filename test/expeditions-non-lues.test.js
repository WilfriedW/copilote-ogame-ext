/* ISS-732 : « Ressources 0 / 0 / 0 » pour une expédition revenue avec 17,96 M
   de métal. Un onglet ouvert avant l'événement republiait la soute vide, datée
   de maintenant, et le journal la prenait pour le résultat. Lancé par
   test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, ta, assert, runPage, chargeWorker }) => {
  const MIN = 60e3, NOW = Date.now(), T = Math.floor(NOW / 1000);
  const DE = '1:90:13', DEST = '1:88:16', FLOTTE = { pr: 1, pf: 1, bc: 1, lc: 485 };
  const app = f => {
    const s = fixtureState(); s.syncAt = NOW; s.moves = []; s.timers = []; if (f) f(s);
    return loadApp(s, NOW, ['S', 'expoJournal', 'expoMessages', 'expoLivraisons', 'expoConnue', 'expoStats', 'expoStatsHtml', 'applyGame']);
  };
  const vol = (ret, arrival, plus) => Object.assign({ arrival, origin: DE, dest: DEST, mission: 15, ret, ships: FLOTTE, cargo: [0, 0, 0], detailConnu: true, lu: NOW }, plus);
  // l'événement a eu lieu il y a dix minutes ; l'heure du retour vient du journal, qui connaît le vol
  const ALLER = T - 10 * 60 - 3600;
  const parti = g => { g.expoJournal([vol(false, ALLER, { lu: (ALLER - 300) * 1000 })], (ALLER - 300) * 1000, 0); return Math.round(g.S.expoLog[0].at / 1000); };
  /* Une ligne telle que l'ancienne version l'a enregistrée. */
  const ligne = (plus, ret) => Object.assign({ cle: 'l' + (ret || 0), at: NOW - 60 * MIN + (ret || 0), sys: '1:88', de: DE, dest: DEST, aller: NOW - 140 * MIN,
    envoi: { ships: FLOTTE, at: 0, src: 'aller' }, retour: { at: NOW - 60 * MIN + (ret || 0), ships: FLOTTE, cargo: [0, 0, 0], lu: NOW - 61 * MIN, final: true },
    cargaison: [0, 0, 0], trouves: {}, pertes: {}, carburant: 0, duree: 2 * 3600e3, evenement: 'ressources', evSrc: 'msg', msg: 'm' + (ret || 0) }, plus);
  const livre = plus => Object.assign({ id: '55', at: NOW - 60 * MIN, de: DE, dest: DEST, cargo: [17961650, 0, 0] }, plus);
  const texte = h => h.replace(/<[^>]+>/g, ' ');

  t("ISS-732 : une soute vide republiée par une page ouverte avant l'événement n'est pas un résultat", () => {
    const g = app(), RET = parti(g);
    g.expoJournal([vol(true, RET, { volsAt: NOW - 60 * MIN })], NOW, 0);
    assert.equal(g.S.expoLog.length, 1);
    assert.ok(!g.expoConnue(g.S.expoLog[0]), 'on ne sait pas encore');
    g.expoJournal([vol(true, RET, { volsAt: NOW - MIN, cargo: [17961650, 0, 0] })], NOW, 0);
    assert.deepEqual(g.S.expoLog[0].cargaison, [17961650, 0, 0], "la page ouverte après l'événement tranche");
    const h = app(); parti(h);
    h.expoJournal([vol(true, RET, { volsAt: NOW - MIN })], NOW, 0);
    assert.ok(h.expoConnue(h.S.expoLog[0]), 'une soute vide lue après reste un résultat');
    assert.equal(h.S.expoLog[0].evenement, 'rien');
  });

  ta("ISS-732 : l'âge de la page voyage avec chaque vol", async () => {
    let stock = { game: { planets: {}, moons: {}, tech: {} } };
    const w = chargeWorker({ get: async () => JSON.parse(JSON.stringify(stock)), set: async o => { stock = { ...stock, ...o }; } });
    await w.merge({ at: NOW, volsAt: NOW - 50 * MIN, planetId: '101', planetType: 'planet', page: 'overview', planets: [{ id: '101' }], levels: {}, stock: {}, timers: [],
      moves: [vol(true, T + 600)], eventList: true, expoRetours: [livre()] });
    assert.equal(stock.game.moves[0].volsAt, NOW - 50 * MIN);
    assert.equal(stock.game.moves[0].lu, NOW, "l'heure de lecture garde son sens");
    assert.equal(stock.game.expoRetours[0].id, '55');
  });

  t("ISS-732 : le message « Retour d'une flotte » répare une ligne enregistrée à zéro", () => {
    const g = app(s => { s.expoLog = [ligne()]; });
    g.applyGame({ meta: {}, planets: {}, moves: [], expoRetours: [livre({ at: NOW - 60 * MIN + 2000 })] });
    const e = g.S.expoLog[0];
    assert.deepEqual(e.cargaison, [17961650, 0, 0]);
    assert.equal(g.expoStats(g.S.expoLog).res[0], 17961650);
    assert.equal(g.expoLivraisons([livre()]), 0, 'le même message ne sert qu\'une fois');
  });

  t('ISS-732 : deux flottes jumelles gardent chacune leur livraison, une autre destination ne prend rien', () => {
    const g = app(s => { s.expoLog = [ligne(), ligne({ aller: NOW - 139 * MIN }, 4000)]; });
    assert.equal(g.expoLivraisons([livre({ dest: '1:89:16' }), livre({ id: '58', at: NOW - 50 * MIN })]), 0);
    assert.equal(g.expoLivraisons([livre({ id: '56', at: NOW - 60 * MIN + 4000, cargo: [5, 0, 0] }), livre()]), 2);
    assert.deepEqual(g.S.expoLog.map(e => e.cargaison[0]), [17961650, 5]);
  });

  t('ISS-732 : une livraison lue rend une expédition jamais relue, et dément une flotte perdue', () => {
    const g = app(); g.expoJournal([vol(false, T - 4 * 3600)], NOW - 5 * 3600e3, 0);
    const e = g.S.expoLog[0], prevu = e.at;
    g.expoJournal([], NOW, 0);
    assert.ok(e.perdue, 'préalable : comptée perdue');
    assert.equal(g.expoLivraisons([livre({ at: prevu + 3000 })]), 1);
    assert.ok(!e.perdue);
    assert.equal(e.evenement, 'ressources');
    assert.equal(e.pertes, null);
    g.expoJournal([], NOW, 0);
    assert.ok(!e.perdue, 'et elle ne le redevient pas');
  });

  t('ISS-732 : une trouvaille annoncée mais non lue dit « non lu » et ne tire pas les moyennes', () => {
    const plein = ligne({ cargaison: [10e6, 0, 0] }, -90000); plein.retour.cargo = [10e6, 0, 0];
    const attente = ligne({ evenement: null, evSrc: undefined }, 60000); attente.retour.final = false;
    const vx = ligne({ evenement: 'vaisseaux' }, 30000);
    const g = app(s => { s.expoLog = [plein, ligne(), vx, attente]; });
    const st = g.expoStats(g.S.expoLog);
    assert.equal(st.n, 3, 'la ligne sans résultat ne compte pas');
    assert.equal(st.liste.length, 4, 'mais elle se voit');
    assert.equal(st.liste[0].cargaison, null);
    assert.equal(st.liste[1].navires, null, 'vaisseaux annoncés, non lus');
    assert.equal(st.liste[2].cargaison, null);
    assert.equal(st.res[0], 5e6, 'moyenne sur les deux soutes lues');
    assert.equal(Math.round(st.rendement), 5e6, 'le rendement ne prend que la ligne complète');
    assert.match(texte(g.expoStatsHtml()), /Ressources\s+non lu/);
    assert.match(texte(g.expoStatsHtml()), /Retour d'une flotte/);
  });

  /* Relevé du 2026-12-26 : deux flottes identiques parties à 7 s d'écart. */
  t("ISS-732 : deux flottes identiques à sept secondes d'écart gardent chacune leur retour", () => {
    const g = app(), r = parti(g), a = ALLER;
    const v = (ret, arrival) => vol(ret, arrival, { lu: (a - 300) * 1000 });
    /* L'estimation du retour se trompe de quelques secondes, dans un sens ou
       dans l'autre selon le trajet : l'ordre ne doit jamais en dépendre. */
    for (const biais of [-60, -9, 0, 9, 60]) {
      g.S.expoLog = [];
      const vols = [v(false, a), v(false, a + 7), v(true, r + biais), v(true, r + biais + 7)];
      g.expoJournal(vols.slice().reverse(), (a - 300) * 1000, 0);
      g.expoJournal(vols, (a - 200) * 1000, 0);
      assert.deepEqual(g.S.expoLog.slice().sort((x, y) => x.aller - y.aller).map(e => e.retour && e.retour.at / 1000), [r + biais, r + biais + 7], 'biais ' + biais);
    }
  });

  t('ISS-732 : la jumelle déclarée perdue faute de retour est réparée, une vraie perte reste', () => {
    const j = (cle, aller, plus) => Object.assign(ligne({ cle, aller, evenement: null, evSrc: undefined, msg: undefined }), plus);
    const a = NOW - 140 * MIN, fin = NOW - 60 * MIN;
    const perdue = { perdue: true, retour: null, evenement: 'perdue', pertes: FLOTTE, at: fin };
    const y = j('y', a); y.retour.final = false;
    const g = app(s => { s.expoLog = [y, j('x', a + 7000, perdue), j('seule', a - 600 * MIN, perdue)]; });
    const de = c => g.S.expoLog.find(e => e.cle === c);
    assert.ok(!de('x').perdue && !g.expoConnue(de('x')), 'résultat inconnu, plus une perte');
    assert.equal(de('x').pertes, null);
    assert.equal(de('x').retour.at, fin);
    assert.equal(de('y').retour.at, fin - 7000);
    assert.ok(de('seule').perdue, 'sans jumelle, la perte reste');
    g.expoJournal([], NOW, 0);
    assert.ok(!de('x').perdue, 'et elle ne revient pas');
  });

  /* ---------- ISS-738 : les messages réels du 2026-12-27 ---------- */

  const REELS = require('./rapports/expedition.json');
  const lit = msgs => JSON.parse(JSON.stringify(runPage({ skin: null, search: '?page=ingame&component=messages',
    heures: { epoch: 1798375693, horloge: '27.12.2026 13:48:13', arrivees: [] }, msgsJeu: msgs }).envois().find(x => x.type === 'snapshot').data));

  t('ISS-738 : la messagerie publie la soute et la flotte de chaque retour', () => {
    const r = lit(REELS).expoRetours, vide = r.find(x => x.id === '8028452'), iris = r.find(x => x.id === '8028263');
    assert.equal(r.length, 2);
    assert.deepEqual(iris, { id: '8028263', at: 1798332210e3, de: DE, dest: DEST, cargo: [17961650, 0, 0], ships: { sc: 1058, lc: 212, pr: 1, bc: 1, pf: 1 } });
    assert.deepEqual([vide.de, vide.dest, vide.cargo], ['1:79:8', '1:79:16', [0, 0, 0]]);
    const m = REELS.find(x => x.id === '8028263');
    assert.equal(lit([{ ...m, bulle: m.bulle.replace('Traqueur', 'Vaisseau inconnu') }]).expoRetours[0].ships, null, 'une flotte lue à moitié passerait pour des pertes');
    assert.equal(lit([{ ...m, texte: m.texte.replace('1:88:16', '1:88:4') }]).expoRetours.length, 0, 'un transport ordinaire ne compte pas');
  });

  t('ISS-738 : la messagerie publie le butin chiffré des rapports', () => {
    const r = Object.fromEntries(lit(REELS).expoMsgs.map(x => [x.id, x.rapport]));
    assert.deepEqual(r['8026974'], { res: 'ressources', cargo: [17961650, 0, 0], ships: {} });
    assert.deepEqual(r['8027557'], { res: 'vaisseaux', cargo: [0, 0, 0], ships: { cr: 37, pr: 4737, pf: 47, hf: 19, bb: 4 } });
    assert.equal(r['8028069'].res, 'pirates');
    assert.equal(r['8027600'].res, 'rien');
    const m = REELS.find(x => x.id === '8026974');
    assert.equal(lit([{ ...m, brut: { ...m.brut, 'data-raw-expeditionresult': 'jamaisVu' } }]).expoMsgs[0].rapport, undefined, 'un résultat inconnu laisse parler le texte');
  });

  /* L'expédition d'Iris telle que le panneau l'avait gardée : rapport déjà
     rangé, soute à zéro, retour à 14:43:30 (heure de Tahiti). */
  const iris = plus => ligne(Object.assign({ aller: 1798330935e3 - 3600e3, at: 1798332210e3, msg: '8026974', envoi: { ships: { sc: 1058, lc: 212, pr: 1, bc: 1, pf: 1 }, at: 0, src: 'aller' },
    retour: { at: 1798332210e3, ships: { sc: 1058, lc: 212, pr: 1, bc: 1, pf: 1 }, cargo: [0, 0, 0], lu: 0, final: true } }, plus));

  t('ISS-738 : un seul des deux messages suffit à chiffrer l\'expédition d\'Iris', () => {
    const lus = lit(REELS);
    for (const jeu of [{ expoMsgs: lus.expoMsgs }, { expoRetours: lus.expoRetours }, { expoMsgs: lus.expoMsgs, expoRetours: lus.expoRetours }]) {
      const g = app(s => { s.expoLog = [iris()]; });
      assert.equal(g.expoStats(g.S.expoLog).liste[0].cargaison, null, 'préalable : non lu');
      g.applyGame({ meta: {}, planets: {}, moves: [], ...jeu });
      const l = g.expoStats(g.S.expoLog).liste[0];
      assert.deepEqual(l.cargaison, [17961650, 0, 0], Object.keys(jeu).join());
      assert.equal(l.evenement, 'ressources');
      assert.equal(l.navires, 0);
      assert.ok(l.gain > 17e6);
    }
  });

  const rapport = (id, at, r) => ({ id, at, coords: DEST, texte: '', rapport: Object.assign({ res: 'ressources', cargo: [0, 0, 0], ships: {} }, r) });

  t('ISS-738 : deux jumelles reçoivent chacune leur rapport, même mal rangé avant', () => {
    const a = NOW - 140 * MIN, evt = a + 3600e3;
    for (const biais of [-60e3, 0, 60e3]) {
      const g = app(s => { s.expoLog = [ligne({ aller: a, msg: 'r2' }, biais), ligne({ aller: a + 7000, msg: 'r1', cle: 'b' }, biais + 7000)]; });
      g.expoMessages([rapport('r1', evt, { cargo: [1, 0, 0] }), rapport('r2', evt + 7000, { cargo: [2, 0, 0] })]);
      assert.deepEqual(g.S.expoLog.slice().sort((x, y) => x.aller - y.aller).map(e => [e.msg, e.cargaison[0]]), [['r1', 1], ['r2', 2]], 'biais ' + biais);
      assert.equal(g.expoMessages([rapport('r1', evt, { cargo: [9, 0, 0] })]), 0, 'relu, il ne change rien');
    }
  });

  t('ISS-738 : un rapport lu en vol dit le butin, et le retour se range dans la même ligne', () => {
    const g = app(), RET = parti(g);
    g.expoMessages([rapport('v', (ALLER + 3600) * 1000, { res: 'vaisseaux', ships: { cr: 37 } })]);
    const e = g.S.expoLog[0];
    assert.ok(g.expoConnue(e));
    assert.deepEqual(e.trouves, { cr: 37 });
    g.expoJournal([vol(true, RET + 900, { volsAt: NOW - 60 * MIN })], NOW, 0);
    assert.equal(g.S.expoLog.length, 1, 'pas de seconde ligne pour le retour');
    assert.equal(e.retour.at, (RET + 900) * 1000);
    g.expoJournal([], (RET + 5 * 3600) * 1000, 0);
    assert.ok(!e.perdue, 'une flotte qui a trouvé quelque chose n\'est pas perdue');
  });

  t('ISS-738 : une trouvaille au rapport sauve une flotte sans retour lu ; une jumelle rend le rapport qui n\'est pas le sien', () => {
    const g = app(); parti(g);
    g.expoMessages([rapport('q', (ALLER + 3600) * 1000, { cargo: [7, 0, 0] })]);
    g.expoJournal([], NOW + 48 * 3600e3, 0);
    assert.ok(!g.S.expoLog[0].perdue);
    const a = NOW - 140 * MIN, h = app(s => { s.expoLog = [ligne({ aller: a, msg: 'r2' }), ligne({ aller: a + 7000, msg: 'x', cle: 'b' }, 7000)]; });
    h.expoMessages([rapport('r2', a + 3600e3 + 7000, { cargo: [2, 0, 0] })]);
    assert.deepEqual(h.S.expoLog.map(e => e.msg), [undefined, 'r2']);
  });

  t('ISS-738 : le retour montre aussi ce qu\'un combat a coûté', () => {
    const g = app(s => { s.expoLog = [ligne({ evenement: 'pirates' })]; });
    g.expoLivraisons([livre({ cargo: [0, 0, 0], ships: Object.assign({}, FLOTTE, { lc: 480 }) })]);
    assert.deepEqual(g.S.expoLog[0].pertes, { lc: 5 });
    const h = app(), RET = parti(h);
    h.expoMessages([rapport('p', (ALLER + 3600) * 1000, { res: 'pirates' })]);
    assert.equal(h.expoStats(h.S.expoLog).liste[0].navires, null, 'avant le retour, les pertes restent inconnues');
    assert.ok(RET);
  });

  /* ENH-748 : attributs repris du code public d'autres extensions, pas d'un
     rapport de s284-fr : à remplacer par un vrai quand il y en aura un. */
  t("ENH-748 : l'antimatière se lit dans le rapport, à part du gain", () => {
    const m = REELS.find(x => x.id === '8026974');
    const am = json => lit([{ ...m, brut: { ...m.brut, 'data-raw-expeditionresult': 'darkmatter', 'data-raw-resourcesgained': json } }]).expoMsgs[0].rapport;
    const r = am('{"darkMatter":1310}');
    assert.deepEqual(r, { res: 'antimatiere', cargo: [0, 0, 0], ships: {}, am: 1310 });
    assert.equal(am('cassé').am, undefined, 'un montant illisible ne donne pas de nombre');
    const autre = ligne({ cargaison: [10e6, 0, 0], aller: NOW - 203 * MIN }, -90000); autre.retour.cargo = [10e6, 0, 0];
    const rien = () => [autre, ligne({ evenement: 'rien', evSrc: undefined, msg: undefined })];
    const sans = app(s => { s.expoLog = rien(); }), avec = app(s => { s.expoLog = rien(); });
    // le même rapport sans trouvaille : seule l'antimatière distingue les deux
    sans.expoMessages([{ id: 'n0', at: NOW - 80 * MIN, coords: DEST, texte: '', rapport: { res: 'rien', cargo: [0, 0, 0], ships: {} } }]);
    const avant = sans.expoStats(sans.S.expoLog);
    assert.doesNotMatch(texte(sans.expoStatsHtml()), /Antimatière/);
    avec.expoMessages([{ id: 'n0', at: NOW - 80 * MIN, coords: DEST, texte: '', rapport: r }]);
    const st = avec.expoStats(avec.S.expoLog), l = st.liste[0];
    assert.equal(l.evenement, 'antimatiere');
    assert.equal(l.antimatiere, 1310);
    assert.equal(l.gain, avant.liste[0].gain);
    assert.equal(st.antimatiere, 1310);
    assert.equal(st.rendement, avant.rendement);
    assert.deepEqual(st.res, avant.res);
    assert.match(texte(avec.expoStatsHtml()), /Antimatière\s+1\s?310/);
    assert.match(texte(avec.expoStatsHtml()), /Antimatière ramenée :\s+1\s?310\s+en 1 expédition /);
    // rechargée, la ligne garde son montant
    const garde = JSON.parse(JSON.stringify(avec.S.expoLog)), h = app(s => { s.expoLog = garde; });
    assert.equal(h.expoStats(h.S.expoLog).antimatiere, 1310);
  });

  t("ENH-748 : une flotte qui a trouvé de l'antimatière n'est pas perdue", () => {
    const g = app(); parti(g);
    g.expoMessages([rapport('am', (ALLER + 3600) * 1000, { res: 'antimatiere', am: 300 })]);
    g.expoJournal([], NOW + 48 * 3600e3, 0);
    assert.ok(!g.S.expoLog[0].perdue);
  });
};
