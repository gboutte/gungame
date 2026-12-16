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

## Marché Commun : deux versions

La carte Marché Commun (`nantes`) existe en deux versions, à ne jamais confondre :

- **Version visite** : la reproduction fidèle du lieu, avec uniquement Pétanque Shop au rez-de-chaussée et
  Fiche-Paie.net à l'étage. C'est la carte actuelle (`src/shared/maps/nantes.ts`). Elle se visite par
  `/?visite` : une seule visite commune, sans arme, sans limite de joueurs, apparition devant la porte de
  l'escalier (voir `docs/architecture.md`, « Visite »).
- **Version jeu** : une variante pensée pour la jouabilité. Elle n'existe pas encore ; tant qu'elle n'existe
  pas, les parties normales jouent la version visite. Quand elle existera, elle la remplacera dans les parties.

Toute demande de modification de cette carte doit dire à quelle version elle s'applique : « version jeu »,
« version visite » ou les deux. **Si Greg ne le précise pas, pose la question avec un formulaire interactif
(AskUserQuestion : version visite / version jeu / les deux) avant toute modification**, même minime.

## Où lire quoi

- `docs/architecture.md` : avant d'ajouter une mécanique, un message réseau, un champ d'état, un paramètre
  de partie ou un réglage joueur. Dit où chaque chose se branche et ce qui doit rester synchronisé.
- `docs/perf-guidelines.md` : avant de toucher au rendu, à `Game.update()`, aux effets, aux assets ou au
  tick serveur. Budgets, règles et points relevés par agent.
- `docs/workflow.md` : pour lancer le jeu à côté des autres agents, tester, commiter, fusionner et
  se coordonner avec les autres sessions.
- `docs/da-brief.md` : périmètre et contraintes de la direction artistique.
- `docs/avatars.md` : pour ajouter un personnage personnalisé (préparation du `.glb`, branchement, vérifications).
