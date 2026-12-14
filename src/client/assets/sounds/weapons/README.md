# Sons d'armes : un fichier par son

Le jeu joue les fichiers de ce dossier. Pour changer un son, remplace le fichier en gardant son nom :
aucun code à modifier, aucune liste à tenir (Vite lit le dossier au build).

Si un fichier manque ou ne se décode pas, le jeu prend le son CC0 intégré (`../guns.ogg`), et à défaut le
son synthétisé. Un fichier refusé est signalé dans la console du navigateur : `[sounds] weapons/<nom>: ignored`.

## Noms de fichiers

`<arme>` est l'identifiant de l'arme dans `src/shared/weapons.ts` :
`pistol`, `revolver`, `smg`, `shotgun`, `ar`, `burst`, `lmg`, `sniper`, `deagle` (Magnum), `knife`.

| Fichier | Rôle | Présent par défaut |
|---|---|---|
| `<arme>.ogg` | Le tir (pour `knife` : le coup dans le vide). | oui, pour les 10 armes |
| `<arme>-2.ogg`, `<arme>-3.ogg`, `<arme>-4.ogg`… | Variantes du tir, tirées au hasard, jamais deux fois la même de suite. La suite doit être continue : sans `-2`, `-3` est ignoré. | 2 ou 3 par arme |
| `<arme>-far.ogg` | Le tir entendu de loin. Joué pour les tirs des autres joueurs à plus de 25 m, à la place du tir normal filtré. | non |
| `pump.ogg` | Pompe, 0,3 s après chaque tir de `shotgun`. | oui |
| `bolt.ogg` | Culasse, 0,55 s après chaque tir de `sniper`. | oui |
| `reload.ogg` | Début du rechargement (chargeur retiré), toutes armes. | oui |
| `reload-end.ogg` | Fin du rechargement (chargeur, culasse) : calé pour se terminer en même temps que le rechargement. | oui |
| `<arme>-reload.ogg`, `<arme>-reload-end.ogg` | Rechargement propre à une arme. Dès que `<arme>-reload` existe, cette arme n'utilise plus `reload` ni `reload-end`. | non |
| `dry.ogg` | Détente sur chargeur vide. Sans fichier : clic synthétisé. | non |
| `knife-hit.ogg` | Couteau qui touche un joueur. | oui |

Une variante sans son fichier de base (`ar-2` sans `ar` lisible) est ignorée : l'arme entière repasse sur
le son intégré.

## Format

- **Ogg/Opus conseillé** (`.ogg`, 48 kHz, 64 kbit/s suffit). `.mp3`, `.m4a`, `.wav` et `.opus` marchent aussi.
  Si deux fichiers ont le même nom, l'ordre de priorité est ogg, opus, mp3, m4a, wav.
  Les anciens Safari ne décodent pas Ogg/Opus (la musique du jeu a la même limite) : ils retombent sur le
  son synthétisé. Pour les couvrir, fournir les fichiers en `.mp3`.
- **Mono conseillé.** La stéréo est acceptée (le panoramique des tirs lointains s'applique quand même) mais
  double le poids.
- **Niveau : crête à −1 dBFS**, pour chaque fichier. Le volume relatif entre les armes est réglé dans
  `src/client/gunsounds.ts` (`GUN_SPECS`), pas dans les fichiers. Les variantes d'une même arme doivent
  avoir la même intensité sonore entre elles. Repère des fichiers fournis : entre −22 et −29 LUFS intégrés
  (mesure `ffmpeg loudnorm` sur le fichier complété à 3 s de silence), les mécaniques entre −14 et −26.
- **Début net** : le son démarre dans les 2 à 3 premières millisecondes, sans silence avant.
- **Durée** : 0,25 à 0,45 s pour les armes automatiques (`smg`, `ar`, `burst`, `lmg` tirent toutes les 70 à
  105 ms), jusqu'à 1,5 s pour les autres. Au-delà de 6 s un fichier est refusé.
- **Poids** : le dossier fait 135 Ko aujourd'hui. Budget : 400 Ko pour l'ensemble.
- **Licence** : uniquement des sons libres de droits pour un jeu public (CC0 de préférence), jamais un
  fichier tiré d'un jeu commercial. Ajouter la source dans `../../CREDITS.md`.

Conversion type avec ffmpeg :

```bash
ffmpeg -i source.wav -ac 1 -ar 48000 -af "loudnorm=I=-24:TP=-1" -c:a libopus -b:a 64k pistol.ogg
```

## Ce que le jeu ajoute tout seul

Légère variation de hauteur (±3 %) et de volume à chaque tir, baisse de la queue du tir précédent en tir
automatique, volume et panoramique selon la distance, filtre passe-bas avec la distance (sauf sur un
fichier `-far`), 14 sons d'armes simultanés au maximum.

## Tester

1. Lancer le client (`npm run dev:client`, ou la commande de `docs/workflow.md`).
2. Ouvrir `/sounds.html` : un bouton par arme (un tir, 1 s à la cadence réelle, de loin), avec en colonnes
   l'ancien son synthétisé, les fichiers de ce dossier, le jeu « style CS » (`../weapons-cs/`), les
   seconds candidats (`../weapons-b/`) et le son intégré. L'indicateur en haut affiche la crête et signale
   un écrêtage.
3. Après avoir remplacé un fichier : recharger la page (redémarrer Vite si le fichier est nouveau).
4. En jeu : F2, mannequins, munitions infinies, choisir l'arme.

Pour adopter un jeu complet, par exemple le style CS : copier `../weapons-cs/*.ogg` dans ce dossier.
Les fichiers par défaut se régénèrent avec `scripts/build-gun-sounds.py`.
