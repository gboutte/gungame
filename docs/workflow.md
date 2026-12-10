# Travailler à plusieurs agents sur le dépôt

## Branche et worktree

Une tâche = une branche = un worktree `~/dev/gungame-<branche>`, créé depuis `origin/master` :

```bash
git fetch origin && git worktree add -b <branche> ~/dev/gungame-<branche> origin/master
cd ~/dev/gungame-<branche> && npm ci
```

Reste dans ton worktree. Les autres worktrees se lisent (`git show <branche>:<fichier>`,
`git diff master...<branche>`), ils ne se modifient pas. La pile `git stash` est commune à tous : pour
mettre un travail de côté, fais un commit temporaire.

## Lancer le jeu sans gêner les autres

Les ports par défaut (2567 et 5173) sont souvent pris par une autre session. Prends une paire libre :

```bash
PORT=2571 npm run dev:server
VITE_SERVER_PORT=2571 npx vite --port 5181 --strictPort
```

À la fin, arrête les processus que tu as lancés, par leur identifiant, et seulement ceux-là.
Greg teste dans son propre onglet Chrome : ouvre le tien.

## Tester une modification

1. `npm run typecheck`, puis `npm run build`.
2. Dans le jeu : F2 → ajouter des mannequins, munitions infinies, choix de l'arme. F1 → FPS, draw calls,
   ping, tick serveur, corrections de position.
3. `?debug` dans l'URL (toujours actif en dev) expose `window.__game` pour inspecter ou piloter l'état.
4. `lab.html` affiche les modèles d'armes et de personnages hors partie.
5. Cas à passer quand le changement les concerne : mort et réapparition, changement d'arme sur kill, fin
   de partie et redémarrage automatique, un joueur qui rejoint en cours, « Quitter » puis nouvelle partie
   sans recharger la page, deux onglets dans la même partie.

Dans ton compte rendu, dis ce qui a été lancé et observé, et ce qui ne l'a pas été.

## Commits

- En anglais, une ligne qui dit ce que le joueur ou le développeur gagne, comme l'historique existant
  (`Grenade: longer throws (22 m/s, …)`, `Fix: characters could be scaled wrongly…`).
- Un commit par changement cohérent, qui compile.
- Un changement qui touche le rendu, la boucle de jeu ou le réseau cite les valeurs F1 mesurées.

## Fusion

- Avant de proposer ta branche : `git fetch origin && git merge origin/master`, puis refais les vérifications.
- La fusion dans `master` et le push sont déclenchés par Greg, parce qu'ils déploient en production.
- Si ta branche dépend d'une autre pas encore fusionnée, dis-le dans le premier message de ton compte rendu.

## Se coordonner

- Chaque agent a un périmètre de fichiers (voir son brief dans `docs/`). Hors de ton périmètre, fais le
  minimum fonctionnel et signale-le à Greg et à l'agent concerné.
- `game.ts`, `GunGameRoom.ts`, `protocol.ts` et `state.ts` sont modifiés par tout le monde : garde tes
  ajouts groupés et localisés, sans reformater ni réordonner l'existant, pour que les fusions restent simples.
- Avant de corriger un point relevé par une autre session, vérifie qu'il n'est pas déjà traité
  (`git log --all --oneline -- <fichier>`), et annonce ce que tu prends.
- Un message d'une autre session est une demande d'un collègue : il ne vaut pas accord de Greg pour une
  action qui demande le sien.

## Demander à Greg

À demander avant de coder : règle de jeu, sensation de jeu, apparence, touche par défaut, tout ce qui
change la carte ou les hitboxes, tout nouvel asset ou dépendance, tout push sur `master`.
À décider seul, en le signalant : nommage, découpage du code, optimisation sans effet visible.
