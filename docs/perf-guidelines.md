# Consignes perf (client + serveur)

À lire par tous les agents qui touchent au jeu (gameplay, DA, réglages, modes, UI).
Rédigé le 2026-12-10 à partir d'une lecture du code des branches `master`, `gameplay`, `da`, `modes`
(pas de mesure en jeu : les chiffres « budget » sont des cibles proposées, à valider avec F1).

## Budgets

| Quoi | Cible | Où le lire |
|---|---|---|
| FPS | 60 stable sur GPU intégré en 1080p, 144 sur carte dédiée | F1 → Rendu |
| Draw calls | < 150 avec 8 joueurs en plein combat | F1 → Draw calls |
| Tick serveur | < 2 ms en moyenne à 8 joueurs | F1 (valeur renvoyée par le pong) |
| Débit descendant | < 15 Ko/s par joueur | F1 → Réseau |
| Bundle principal | ≤ 500 Ko gzip (aujourd'hui ~473 Ko) | `npm run build` |

Avant chaque commit qui touche au rendu, à la boucle de jeu ou au réseau : ouvrir F1 avec 6 mannequins
(menu F2) et vérifier que ces valeurs n'ont pas bougé. Si elles bougent, le dire dans le message de commit.

## Règles communes

1. **Rien ne se crée pendant un combat.** Pas de `new Mesh`, `CreateSphere/Box/Plane`, `new StandardMaterial`,
   `new DynamicTexture`, `MergeMeshes` après l'initialisation. Tout passe par un pool créé au démarrage
   (modèle à suivre : `src/client/fx.ts`), avec un plafond.
2. **Pas de premier affichage en plein combat.** Un matériau jamais affiché compile son shader la première
   fois qu'il est rendu, et une variante (transparence via `visibility < 1`, nouvelle lumière, skinning)
   est un autre shader. Préchauffer au chargement tout ce qui apparaîtra plus tard.
3. **Boucle `update()` : pas d'allocations évitables.** Pas de `[...tableau]`, `map/filter/sort`, objets
   littéraux ou `new Vector3` à chaque frame ; réutiliser des temporaires. Ce qui ne change que sur un
   événement se calcule sur l'événement, pas à chaque frame.
4. **DOM : écrire seulement si la valeur change** (`Hud.changed()`), jamais de lecture de layout dans la
   boucle (`clientWidth`, `getBoundingClientRect`, `offsetWidth`).
5. **État Colyseus = ce qui dure, messages = ce qui arrive.** Dans le schéma : uniquement des champs qui
   changent rarement, ou la position. Jamais un compteur ou un timer qui change à chaque tick : envoyer un
   horodatage de fin (comme `nadeAt`, `endsAt`). Types les plus petits possibles (`uint8`, `float32`).
6. **Tout nouveau message client → serveur est validé et limité en fréquence** dans son handler, et son
   coût serveur est borné (nombre de rayons, durée simulée).
7. **Le serveur ne simule que le nécessaire** : pas de boucle sur toutes les paires de joueurs à chaque
   tick, pas de `JSON.stringify` ni de `console.log` dans `tick()` ou dans un handler à 30 Hz.
8. **Tout ce qui pèse est chargé à la demande** (`import()`), comme le loader glTF et `postfx`.
   Aucune nouvelle dépendance npm côté client sans en donner le poids gzip.

## Agent gameplay

- **Aperçu de grenade** (`handleGrenade`) : `simulateGrenade` tourne à chaque frame tant que G est tenu
  (jusqu'à 480 pas × toutes les boîtes de la carte, et un tableau alloué par point). Ne recalculer que si
  la visée ou la position a changé, ou plafonner à 30 Hz, et réutiliser le tableau de points.
- **Grenades et explosions** (`grenades.ts`) : `CreateSphere` + `dispose` à chaque lancer et à chaque
  explosion. Faire un pool de quelques sphères créées au démarrage. Le souffle utilise `visibility < 1` :
  l'afficher une fois hors champ au chargement, sinon la première explosion de la partie saccade.
- **Coup de couteau rapide** : `vm.setWeapon(KNIFE_INDEX)` puis retour à l'arme reconstruit deux fois le
  modèle et les bras (`MergeMeshes` + `convertToFlatShadedMesh`) à chaque pression de V. À faire avec la DA :
  garder les modèles en cache et les masquer/afficher (voir section DA).
- `handleQuickMelee` : sortir `raycastMap` de la boucle sur les avatars (même rayon recalculé par joueur).
- **Serveur** : `handleThrow` et `handleMelee` valident et limitent déjà la fréquence, c'est le bon modèle.
  Garder `nadeFuse` borné (le coût de la simulation est proportionnel à la mèche).
  `moveParams()` recopie tous les paramètres à chaque message `input` (≈ 240 fois/s à 8 joueurs) :
  le mettre en cache et l'invalider quand F2 ou les paramètres de partie changent.
- Tout nouveau projectile ou zone d'effet : trajectoire déterministe partagée + un message au départ et un
  à la fin (comme la grenade), jamais une position synchronisée dans l'état.

## Agent DA

- **Post-process** (`postfx.ts`) : activé par défaut, il ajoute une cible de rendu MSAA ×4 hors écran et
  une passe plein écran. C'est probablement le poste le plus cher sur GPU intégré. Mesurer avec F1
  (avec / sans) et lier son activation au niveau de qualité (voir Réglages). Piste moins chère à évaluer :
  contraste et courbes appliqués dans les matériaux (`scene.imageProcessingConfiguration`, sans passe
  supplémentaire) et vignette en CSS. Limite connue : le ciel (`clearColor`) n'est pas traité.
- **Ombres** : carte en PCF avec toute l'arène statique dedans, pilotée par le réglage de qualité
  (`QUALITY` dans `game.ts`) : 2048 à chaque frame en Élevé, 1024 une frame sur deux en Moyen, aucune en Bas.
- **Modèles d'armes** (`models.ts`) : `buildWeaponMesh` reconstruit la géométrie depuis le JSON à chaque
  changement d'arme, pour la vue subjective et pour chaque avatar. Dans un gun game cela tombe sur chaque
  kill, donc au pire moment. Construire les 10 géométries une fois, puis cloner ou instancier.
- **Personnages** : matériaux PBR via le loader glTF (chunk de ~1 Mo, ~240 Ko gzip, plus les shaders PBR)
  pour des aplats de couleur. Convertir en `StandardMaterial` au chargement et préchauffer le shader avec
  skinning avant le premier adversaire. Compter les draw calls par soldat (chaque mesh compte deux fois
  avec la passe d'ombre) et les donner dans le commit.
- **Traceurs** : 60 meshes séparés au maximum, donc jusqu'à 60 draw calls. Passer en instances comme les
  particules.
- **FX** : garder le modèle actuel (pool, plafond, matériaux partagés). Tout nouvel effet annonce son
  plafond. Pas de nouvelle lumière dynamique : une lumière de plus recompile et alourdit tous les matériaux.
- **Assets** : un fichier `.glb` ≤ 500 Ko, textures ≤ 1024 px en puissances de deux, pas de texture là où
  une couleur de vertex suffit. Donner le nombre de triangles de chaque nouveau modèle.
- `applyPitch` (avatar) alloue un quaternion et un vecteur par avatar et par frame : réutiliser des temporaires.

## Agent réglages

- **Réglage « Qualité graphique »** (Auto / Bas / Moyen / Élevé, `Settings.quality`, table `QUALITY` de
  `game.ts`) : ombres (sans / 1024 une frame sur deux / 2048), post-process et antialiasing (aucun en Bas),
  échelle de rendu (1 / 1,25 / 1,5 pixel écran par pixel CSS au plus). « Auto », le défaut, part d'Élevé et
  descend d'un cran après deux fenêtres de 3 s sous 50 fps ; il ne remonte pas (le niveau atteint est gardé
  pour la page). Tout nouvel effet coûteux se branche sur cette table. Restent à faire : plafonds de
  particules, option « Afficher les FPS ».
- Un réglage s'applique à chaud, sans recréer le moteur ni la scène, et sans recharger la page.
- `localStorage` : écriture au changement seulement (curseurs : à la fin du geste), jamais de lecture dans
  la boucle de jeu.
- Viseur personnalisé : variables CSS posées au changement, rien par frame.
- Touches configurables : la résolution action → touche se fait à l'appui (ou une fois au changement des
  réglages), pas en parcourant toutes les touches enfoncées pour chaque action à chaque frame.
- Spectateur / killcam : réutiliser la caméra et la scène existantes, jamais un second rendu de scène.
- Paramètres de partie : la chaîne JSON `state.settings` est acceptable parce qu'elle change rarement ;
  ne rien y mettre qui évolue pendant la partie.

## État au 2026-12-10

Faits sur la branche `gameplay` (44bbabc) : pools de grenades et préchauffage, aperçu limité à 30 Hz,
couteau rapide sans changement de modèle, `moveParams()` en cache.

Faits sur la branche `perf` : géométries d'armes construites une fois puis clonées, bras de la vue
subjective en cache, traceurs en instances, temporaires dans `applyPitch`, modèle de personnage rechargé
quand la scène change (deuxième partie sans recharger la page), allocations par frame retirées de la partie
HUD de `Game.update()`, largeur du canvas lue au `resize`, `/assets` servi en `immutable` un an.

Vérifié en production : Cloudflare compresse en brotli (bundle principal ~484 Ko sur le réseau).

Personnages (branche `perf-avatars`) : les modèles du kit arrivent découpés en un morceau par couleur
(jusqu'à 10). `weldCharacter` (`avatarMerge.ts`) les soude au chargement en deux maillages skinnés : la
partie teintée à la couleur du joueur, et le reste avec ses couleurs dans les sommets. Un personnage coûte
2 draw calls (plus 2 dans la passe d'ombre) quel que soit le modèle. `preloadCharacters(scene, shadows)`
compile aussi leurs shaders (matériau skinné et profondeur d'ombre) sur une copie cachée dès le chargement :
elle reste dans la scène, désactivée, car le moteur libère un programme avec le dernier maillage qui l'utilise.

Reste à décider avec Greg : passage des personnages en `StandardMaterial`.

**Collisions** : `shared/boxGrid.ts` range les boîtes d'une carte dans une grille au sol ; `collidesAt`,
`stepBody`, `raycastMap` et la grenade ne testent que les boîtes des cases voisines, dans l'ordre du tableau
(le résultat est identique au bit près au parcours complet, client et serveur). Toute nouvelle requête sur
les boîtes passe par cette grille, pas par une boucle sur `map.boxes`.
