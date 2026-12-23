/* ISS-709 : un objet du jeu avance la fin d'un chantier : la fin neuve remplace
   l'ancienne au lieu de s'y ajouter (capture de Wilfried du 2026-12-23,
   Astrophysique 17 affichée quatre fois). Lancé par test/run.js. */
module.exports = ({ ta, assert, chargeWorker }) => {
  const monde = timers => {
    let garde = { planets: {}, timers };
    const efface = [], now = Date.now();
    const w = chargeWorker({ get: async () => ({ game: garde }), set: async o => { garde = o.game || garde; } }, { clear: k => efface.push(k) });
    const lit = (timers, ouverte, planetId = '1001') => w.merge({ planetId, planetType: 'planet', page: 'overview', ships: {}, at: now, ouverte, planets: [{ id: '1001' }, { id: '1002' }], timers });
    return { lit, efface, now, fins: () => garde.timers.map(t => t.end).sort() };
  };
  const S0 = Math.round(Date.now() / 1000), H = 3600;
  const astro = h => ({ end: S0 + h * H, techId: '124', type: 'research', label: 'Astrophysique', planetId: null });
  const mine = (h, planetId = '1001', techId = '1') => ({ end: S0 + h * H, techId, type: 'building', label: 'Mine', planetId });

  ta('file raccourcie : la même recherche ne reste pas à ses anciennes fins', async () => {
    const m = monde([astro(20), astro(19), astro(18.5)]);
    await m.lit([astro(16)], m.now);
    assert.deepEqual(m.fins(), [S0 + 16 * H], 'les doublons déjà gardés partent aussi');
    for (const h of [20, 19, 18.5]) assert.ok(m.efface.includes(`tm|124|g|${S0 + h * H}`), 'rappel retiré : ' + h);
    assert.ok(!m.efface.includes(`tm|124|g|${S0 + 16 * H}`), 'la vraie fin garde son rappel');
  });

  ta('file raccourcie : bâtiment, forme de vie et chantier spatial suivent la même règle', async () => {
    for (const [type, techId] of [['building', '1'], ['lfbuilding', '11101'], ['lfresearch', '11201'], ['shipyard', '203']]) {
      const f = h => ({ end: S0 + h * H, techId, type, label: type, planetId: '1001' }), m = monde([f(5)]);
      await m.lit([f(3)], m.now);
      assert.deepEqual(m.fins(), [S0 + 3 * H], type);
    }
  });

  ta('file raccourcie : une autre planète, une autre file et une fin passée ne bougent pas', async () => {
    const passee = { ...mine(0), end: S0 - 60 };
    const m = monde([mine(5, '1002'), astro(9), passee]);
    await m.lit([mine(3)], m.now);
    assert.deepEqual(m.fins(), [S0 - 60, S0 + 3 * H, S0 + 5 * H, S0 + 9 * H].sort());
  });

  ta('file raccourcie : une page sans minuteur n\'efface rien', async () => {
    const m = monde([astro(9), mine(5)]);
    await m.lit([], m.now);
    assert.equal(m.fins().length, 2);
  });

  ta('file raccourcie : plusieurs fins lues sur la même page restent', async () => {
    const lot = h => ({ end: S0 + h * H, techId: '203', type: 'shipyard', label: 'Grand transporteur', planetId: '1001' });
    const m = monde([lot(6)]);
    await m.lit([lot(2), lot(4)], m.now);
    assert.deepEqual(m.fins(), [S0 + 2 * H, S0 + 4 * H]);
  });

  ta('file raccourcie : un onglet resté ouvert ne ramène pas l\'ancienne fin', async () => {
    const m = monde([]);
    await m.lit([astro(20)], m.now - 5000);
    await m.lit([astro(16)], m.now - 1000);
    await m.lit([astro(20)], m.now - 5000);
    assert.deepEqual(m.fins(), [S0 + 16 * H]);
    await m.lit([astro(18)], m.now);
    assert.deepEqual(m.fins(), [S0 + 18 * H], 'annulée puis relancée : la page neuve fait foi, même plus tardive');
  });
};
