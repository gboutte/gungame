# Gun Game

FPS multijoueur de navigateur (Babylon.js 9, Colyseus 0.18, Vite, TypeScript), jusqu'à 8 joueurs.
Plusieurs agents travaillent en parallèle, chacun sur sa branche et dans son worktree `~/dev/gungame-<branche>`.

## Règles de base

- **`master` = production.** Chaque push sur `master` déploie (GitHub Actions → CapRover). Commite sur ta
  branche ; un push sur `master` se fait seulement quand Greg le demande, à chaque fois.
- **Le serveur fait foi.** Le client prédit et affiche, le serveur valide et décide (dégâts, kills, progression).
- **Les choix de game design et de rendu appartiennent à Greg.** Propose avec des options concrètes
  (AskUserQuestion, ta recommandation en premier), code une fois le choix validé.
- **Vérifie avant de dire que c'est fait** : `npm run typecheck`, `npm run build`, puis le jeu lancé avec des
  mannequins (F2) et F1 ouvert.
- Textes visibles par les joueurs en français ; code, commentaires et messages de commit en anglais.

## Où lire quoi

- `docs/architecture.md` : avant d'ajouter une mécanique, un message réseau, un champ d'état, un paramètre
  de partie ou un réglage joueur. Dit où chaque chose se branche et ce qui doit rester synchronisé.
- `docs/perf-guidelines.md` : avant de toucher au rendu, à `Game.update()`, aux effets, aux assets ou au
  tick serveur. Budgets, règles et points relevés par agent.
- `docs/workflow.md` : pour lancer le jeu à côté des autres agents, tester, commiter, fusionner et
  se coordonner avec les autres sessions.
- `docs/da-brief.md` : périmètre et contraintes de la direction artistique.
- `docs/avatars.md` : pour ajouter un personnage personnalisé (préparation du `.glb`, branchement, vérifications).
