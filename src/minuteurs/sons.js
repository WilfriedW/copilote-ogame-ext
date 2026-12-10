/* ---------- les packs de sons ----------
   Ce que le panneau joue quand une fin demande un geste du joueur (ENH-495).
   Un pack n'est qu'une partition : des notes datées, que `joueNotes` confie à
   WebAudio. Tout est synthétisé sur place, sans fichier ni extrait d'une œuvre
   existante, pour rester sans dépendance, sans réseau et libre de droits.
   Le classement action/information (ENH-242) reste ailleurs : un pack change
   le timbre, jamais ce qui sonne. */

/**
 * Une note de partition.
 * @typedef {object} Note
 * @property {number} t départ, en secondes après le premier son
 * @property {number} [f] fréquence de départ, en Hz (oscillateur)
 * @property {number} dur durée jusqu'au silence, en secondes (celle du fichier pour un échantillon)
 * @property {OscillatorType} [type] forme d'onde (oscillateur)
 * @property {number} vol volume de crête, entre 0 et 1
 * @property {Array<[number, number]>} [glisse] paliers [Hz, secondes après le départ de la note]
 * @property {[number, number]} [vib] vibrato [Hz, amplitude en Hz]
 * @property {string} [ech] nom d'un échantillon de sons-kenney/, à la place de l'oscillateur
 */

/* Le carillon d'origine, note pour note : un joueur qui ne touche à rien ne
   doit rien entendre de changé. */
const CLASSIQUE = [0, .22, .44, .9, 1.12, 1.34].map((t, i) =>
  ({ t, f: [660, 880, 1100][i % 3], dur: .2, type: 'sine', vol: .25 }));

/* Le « nya~ » : une voix qui monte vite puis retombe en traînant, triangle
   pour le grain, vibrato pour le côté chanté. */
const nya = (t, bas, haut, fin) =>
  ({ t, f: bas, dur: .42, type: 'triangle', vol: .22, glisse: [[haut, .07], [fin, .34]], vib: [7, 22] });
/* Les étincelles : petits bips aigus, très courts. */
const bip = (t, f, vol = .14) => ({ t, f, dur: .12, type: 'triangle', vol });

const UWU = [
  bip(0, 1047), bip(.07, 1319), bip(.14, 1568), bip(.21, 2093),
  nya(.38, 520, 1250, 880),
  { t: .88, f: 400, dur: .09, type: 'sine', vol: .2, glisse: [[1600, .06]] },
  nya(1.02, 620, 1480, 1050),
  bip(1.5, 2093, .1), bip(1.58, 2637, .1)
];

/* Le pack Kawaii (ENH-498) : de vrais sons, tirés d'« Interface Sounds » de
   Kenney, sous licence CC0 (sons-kenney/License.txt). Une bulle, une montée,
   une clochette, deux fois. Les fichiers voyagent dans l'extension : les lire
   n'appelle aucun serveur. */
/* `dur` : la longueur du fichier, pour que la partition dise où elle finit. */
const sonKenney = (t, nom, long, vol = .3) => ({ t, ech: nom, dur: long, vol });
const KAWAII = [
  sonKenney(0, 'drop_003', .19), sonKenney(.15, 'maximize_009', .22), sonKenney(.45, 'confirmation_004', .49, .25),
  sonKenney(1, 'drop_002', .19), sonKenney(1.15, 'confirmation_001', .29), sonKenney(1.45, 'glass_001', .28, .22)
];

/** Les packs proposés dans Réglages, le premier étant celui par défaut. */
export const SONS = {
  classique: { nom: 'Classique', notes: CLASSIQUE },
  uwu: { nom: 'UwU', notes: UWU },
  kawaii: { nom: 'Kawaii', notes: KAWAII }
};

/* Les échantillons décodés, gardés : le décodage ne se refait pas à chaque
   fin de minuteur. `null` = en cours. */
const tampons = new Map();
/**
 * Décode les échantillons d'une partition, une seule fois chacun. Chemin
 * relatif à sidepanel.html, la page qui joue.
 * @param {AudioContext} ctx
 * @param {Note[]} notes
 * @returns {Promise<void>|null} null quand il n'y a rien à décoder : on joue tout de suite
 */
export function prepareNotes(ctx, notes) {
  const noms = [...new Set(notes.filter(n => n.ech).map(n => n.ech))].filter(n => !tampons.has(n));
  if (!noms.length) return null;
  return Promise.all(noms.map(nom => {
    const p = fetch(`src/minuteurs/sons-kenney/${nom}.ogg`)
      .then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b))
      .then(buf => { tampons.set(nom, buf); })
      .catch(() => { tampons.delete(nom); });
    tampons.set(nom, null);
    return p;
  })).then(() => {});
}

/**
 * La partition d'un pack ; un nom inconnu, venu d'une vieille sauvegarde ou
 * d'une faute, retombe sur le carillon plutôt que de se taire.
 * @param {string} [pack]
 * @returns {Note[]}
 */
export function notesDuPack(pack) {
  return (SONS[pack] || SONS.classique).notes;
}

/**
 * Joue une partition sur un contexte WebAudio déjà déverrouillé.
 * @param {AudioContext} ctx
 * @param {Note[]} notes
 */
export function joueNotes(ctx, notes) {
  const t0 = ctx.currentTime;
  for (const n of notes) {
    if (n.ech) {
      /* Un échantillon pas encore décodé se tait plutôt que de retarder les autres. */
      const buf = tampons.get(n.ech);
      if (!buf) continue;
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = buf; g.gain.value = n.vol;
      src.connect(g).connect(ctx.destination);
      src.start(t0 + n.t);
      continue;
    }
    const a = t0 + n.t, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = n.type;
    o.frequency.setValueAtTime(n.f, a);
    for (const [f, dt] of n.glisse || []) o.frequency.exponentialRampToValueAtTime(f, a + dt);
    if (n.vib) {
      const lfo = ctx.createOscillator(), prof = ctx.createGain();
      lfo.frequency.value = n.vib[0]; prof.gain.value = n.vib[1];
      lfo.connect(prof).connect(o.frequency);
      lfo.start(a); lfo.stop(a + n.dur + .02);
    }
    /* Attaque et chute exponentielles : sans elles, chaque note claque. */
    g.gain.setValueAtTime(.0001, a);
    g.gain.exponentialRampToValueAtTime(n.vol, a + .02);
    g.gain.exponentialRampToValueAtTime(.0001, a + n.dur);
    o.connect(g).connect(ctx.destination);
    o.start(a); o.stop(a + n.dur + .02);
  }
}
