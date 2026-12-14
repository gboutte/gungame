# Ajouter un avatar (personnage personnalisé)

Bastien et Théophile sont des avatars faits avec un outil de création d'avatar et exportés en `.glb`. Le
jeu leur donne les animations du kit de personnages (Quaternius) au chargement : le modèle n'apporte que
son maillage, sa texture et son squelette. Ce document explique comment en ajouter un nouveau.

## Ce qu'il faut au départ

Un `.glb` avec :

- un seul maillage skinné, une texture (atlas) ;
- un squelette humanoïde : hanches, colonne, cou, tête, épaules, bras, avant-bras, mains et doigts,
  cuisses, jambes, pieds. Deux conventions de noms sont reconnues : celle de Bastien (`LeftUpperArm`,
  `LeftLowerLeg`, `LeftIndexProximal`…) et celle de type Mixamo (`LeftArm`, `LeftForeArm`, `LeftUpLeg`,
  `LeftHandIndex1`…) ;
- une pose de repos debout, bras le long du corps (A-pose, comme Bastien) ou en T-pose (comme
  Théophile) ;
- les clips éventuels n'ont pas d'importance : ils sont supprimés.

Mets le fichier source hors du dépôt (il fait environ 3 Mo, il n'est pas commité).

## 1. Préparer le fichier

Le script `scripts/prep-avatar.mjs` réduit le modèle à la taille des autres (environ 350 Ko, 4 500
sommets, 6 800 triangles, atlas 1024 px). Il renomme aussi les os, remet la pose de repos au format attendu,
grossit le corps pour remplir les hitboxes et isole le vêtement qui prend la couleur du joueur.

Les outils ne sont pas des dépendances du jeu. Installe-les dans un dossier à part :

```bash
mkdir /tmp/gltf-tools && cd /tmp/gltf-tools
npm i @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp
```

Ajoute une entrée dans `AVATARS`, en haut du script (copie celle de Théophile) :

| Champ | Rôle |
|---|---|
| clé (`theophile`) | Nom du fichier produit : `src/client/assets/characters/<clé>.glb`. |
| `name` | Préfixe des matières : `<name>_Skin` et `<name>_Main` (sans accent). |
| `bones` | `MIXAMO` si les os ont des noms de type Mixamo ; à omettre sinon. |
| `repose` | À mettre si le modèle est en T-pose ou si ses os ne sont pas orientés le long des membres (cas de Théophile : tous les os alignés sur les axes du monde). Cette étape attend justement des os alignés sur le monde et s'arrête avec un message sinon. Pour vérifier l'orientation : le lab (étape 3) montre des jambes repliées quand elle ne va pas. |
| `ratio` | Part des triangles gardés. Vise environ 6 800 triangles en sortie. |
| `bulk` | Épaississement du corps, de la tête, des bras et des mains. Les valeurs de Bastien conviennent en général. |
| `tint` | Partie qui prend la couleur du joueur : `area(u, v)` (des rectangles de l'atlas, `v` depuis le haut) ou `pick(r, g, b)` (une teinte), et `value` (le canal qui donne les plis). `ref: 0` règle la luminosité tout seul. |

Pour choisir `tint`, regarde l'atlas : prends le vêtement principal (veste, sweat). Un vêtement très
sombre passe bien, le script l'éclaircit en gris avant de le teinter.

Puis lance le script depuis le dossier des outils :

```bash
cd /tmp/gltf-tools
node ~/dev/gungame-<branche>/scripts/prep-avatar.mjs <clé> /chemin/vers/export.glb
```

Il affiche le nombre de faces teintées et le poids du fichier produit. Ce qu'il faut voir :

- environ 350 Ko ;
- deux matières ;
- quelques milliers de faces teintées.

## 2. Le brancher dans le jeu

Trois lignes, dans cet ordre :

1. `src/client/avatar.ts` : l'import du `.glb` et une entrée dans `KINDS`, à la fin :
   `{ url: <clé>Url, main: "<name>_Main", retarget: true }`.
2. `src/client/main.ts` : le nom affiché, à la fin de `OUTFIT_NAMES` (en français, accents permis).
3. `src/shared/constants.ts` : `OUTFIT_COUNT` + 1.

Ajoute toujours à la fin : `Player.outfit` est un index, et les joueurs gardent le leur dans
`localStorage`.

Rien d'autre à toucher : l'accueil, le menu pause, les mannequins, le podium et le lab suivent `KINDS`
et `OUTFIT_COUNT`.

## 3. Vérifier

1. `npm run typecheck` et `npm run build` (bundle principal sous 500 Ko gzip ; le `.glb` est chargé à part).
2. Dans le lab, `lab.html?chars&outfit=<index>` montre tous les états :
   - attente, marche, sprint, accroupi, tir, protection, mort ;
   - ajoute `&side` pour la vue de profil et `&hitbox` pour les hitboxes.

   À regarder :
   - pieds au sol ;
   - jambes qui plient dans le bon sens ;
   - buste droit ;
   - arme dans la main droite ;
   - corps qui remplit les hitboxes.
3. `lab.html?podium&n=3&o=<index>,3,0` : le bras levé du vainqueur.
4. Une partie avec des mannequins (F2), F1 ouvert : moins de 150 draw calls.

## Problèmes déjà rencontrés

| Symptôme | Cause | Remède |
|---|---|---|
| Jambes repliées sous le sol, bras écartés | Os non orientés le long des membres, ou T-pose | `repose` dans l'entrée. |
| `retarget: no bone …` dans la console | Un os n'a pas le nom attendu | Compléter le renommage (`MIXAMO` ou une table à toi dans `bones`). |
| Le lab reste noir, erreur 504 « Outdated Optimize Dep » | Cache de Vite périmé (dossier `node_modules` partagé entre worktrees) | Relancer ton Vite. |
| Coups qui semblent passer à côté | Corps trop fin pour les hitboxes communes | Augmenter `bulk`. |
| Vêtement presque noir une fois teinté | Mauvaise zone dans `tint` | Vérifier les rectangles sur l'atlas. |

Pour les détails techniques du retargeting, voir `docs/architecture.md` (« Tenue avec son propre
squelette ») et l'en-tête de `src/client/retarget.ts`.
