/* ---------- les briques de balisage ----------
   Les gabarits que plusieurs onglets partagent : la bascule Oui/Non
   (`bascule`), l'explication derrière un ⓘ (`infoBulle`) et la jauge d'une ligne
   chiffrée (`gauge`).

   Vue de l'issue #49. Elle n'importe rien : ce sont des chaînes. */

/* Oui/Non : une bascule, pas une liste déroulante. Deux états se lisent d'un
   coup d'œil et tiennent sur une ligne, là où le select coûtait un titre, une
   ligne de plus et un clic pour voir ce qu'on savait déjà. */
export const bascule = (id, attr, label, coche, note='') =>
  `<label class="f bascule"><span>${label}${note?' '+infoBulle(note):''}</span><input type="checkbox" id="${id}" ${attr} ${coche?'checked':''}></label>`;
/* Une explication se lit à la demande, derrière un ⓘ : posée sous chaque
   champ, elle étirait les cartes et coinçait le texte dans la colonne du
   menu. La bulle s'ouvre au survol et au focus (un toucher la donne aussi),
   sur toute la largeur de la carte ; un clic dessus ne coche ni ne replie rien
   (evenements.js). */
export const infoBulle = (html, label='Explication') =>
  `<span class="infob" tabindex="0" role="button" aria-label="${label}">ⓘ<span class="bulle" role="tooltip">${html}</span></span>`;
export const gauge = (k,cls,label,v,sub) => `<div class="gauge"><span class="k"><i class="bg-${cls}"></i>${label}</span><span class="v c-${cls}">${v}</span>${sub?`<span class="s">${sub}</span>`:''}</div>`;
