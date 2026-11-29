// Prise en main au premier lancement (5 écrans). Relançable depuis Profil.
(function () {
  'use strict';
  const KEY = 'rtw.onboarded';
  const get = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const set = () => { try { set(); } catch (e) { /* stockage indisponible : signalé par l'appli */ } };
  const STEPS = [
    { t: 'Bienvenue', b: `Run to Win construit ton plan de course à pied et l'adapte après chaque séance, selon ce que tu as <b>réellement</b> fait (durées tenues, effort ressenti, cardio, douleurs).<br><br>Le plan démarre le <b>20 décembre 2026</b>, en course/marche : 20 s de course pour commencer, jusqu'à 30 min sans marcher.` },
    { t: '1. Ton profil', b: `Dans <b>Profil</b> : date de naissance (zones cardio), poids, taille, et ton <b>badminton</b> (jour, durée, intensité). Le badminton compte dans la fatigue : pas de séance dure le jour même ni le lendemain d'une séance intense.` },
    { t: '2. Tes objectifs', b: `Dans <b>Progrès › Mes objectifs</b> : Veni Vici 18 km (13/11/2027), Martigues-Carro (juin 2028) et Marseille-Cassis (oct. 2028) sont préchargés. Tu peux ajouter n'importe quelle course ou objectif (temps, allure, minutes sans marcher, distance, finir). L'appli affiche franchement la probabilité de réussite.` },
    { t: '3. Tes jours', b: `Dans <b>Plan</b>, coche tes jours de course : 3 jours = 2 fractionnés doux + 1 endurance. Le plan se recalcule aussitôt. Tu peux déplacer ou échanger une séance dans la semaine.` },
    { t: '4. Pendant la séance', b: `Écouteurs, puis <b>▶ Démarrer</b>. La séance devient une piste audio : la voix annonce chaque changement (course, marche, allure, zone cardio) et <b>continue écran verrouillé</b>. Lance aussi ta montre pour le GPS et le cardio. Le GPS du téléphone ne marche qu'écran allumé.<br><br>Après : <b>Saisir le résultat</b> (ressenti 1 à 10, douleur, fichier de la montre). Sois honnête, le plan en dépend.` },
  ];
  function show(i) {
    const s = STEPS[i];
    const body = document.getElementById('sheetBody');
    body.innerHTML = `<div class="muted small">${i + 1} / ${STEPS.length}</div><h2>${s.t}</h2><p>${s.b}</p>
      <div class="row">${i ? '<button class="btn alt grow" data-ob="prev">Retour</button>' : '<button class="btn alt grow" data-ob="done">Passer</button>'}
      <button class="btn grow" data-ob="${i < STEPS.length - 1 ? 'next' : 'done'}">${i < STEPS.length - 1 ? 'Suivant' : 'C\'est parti'}</button></div>`;
    body.dataset.ob = i;
    document.getElementById('sheet').hidden = false;
  }
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ob]');
    if (!b || b.id === 'sheetBody') return;
    const i = Number(document.getElementById('sheetBody').dataset.ob || 0);
    if (b.dataset.ob === 'next') show(i + 1);
    else if (b.dataset.ob === 'prev') show(i - 1);
    else if (b.dataset.ob === 'done') { localStorage.setItem(KEY, '1'); document.getElementById('sheet').hidden = true; delete document.getElementById('sheetBody').dataset.ob; }
    else if (b.dataset.ob === 'start') show(0);
  });
  window.Onboarding = { show };
  if (!get() && !new URLSearchParams(location.search).has('noonboard')) setTimeout(() => show(0), 300);
})();
