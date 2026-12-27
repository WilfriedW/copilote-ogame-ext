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

  t("ISS-732 : la messagerie publie les retours d'expédition, montants exacts", () => {
    const HEURE = { epoch: 1794988642, horloge: '18.11.2026 08:57:22', arrivees: [] };
    const m = (id, texte, titre) => ({ id, titre: titre || 'Retour d`une flotte', date: '18.11.2026 08:50:00', texte });
    const trajet = 'Votre flotte revient sur la planète Iris [1:90:13] depuis la planète ';
    const snap = runPage({ skin: null, search: '?page=ingame&component=messages', heures: HEURE, msgsJeu: [
      m(1, trajet + '[1:88:16]. La flotte livre : Métal 17.961.650'),
      m(2, trajet + '[1:88:16]. La flotte livre : Métal1.000Cristal2.000Deutérium30'),
      m(3, trajet + '[1:88:16]. La flotte ne livre pas de ressources'),
      m(4, trajet + '[1:88:4]. La flotte livre : Métal 5.000'),
      m(5, trajet + '[1:88:16]. La flotte livre : Métal 17,9M')] }).envois().find(x => x.type === 'snapshot').data;
    assert.deepEqual(JSON.parse(JSON.stringify(snap.expoRetours)).map(r => [r.id, r.de, r.dest, r.cargo]), [
      ['1', DE, DEST, [17961650, 0, 0]], ['2', DE, DEST, [1000, 2000, 30]], ['3', DE, DEST, [0, 0, 0]]]);
    assert.equal(snap.expoRetours[0].at, Date.UTC(2026, 10, 18, 7, 50, 0));
    assert.equal(snap.expoMsgs.length, 0);
  });
};
