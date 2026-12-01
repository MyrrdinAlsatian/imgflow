# Direction de composition et reproduction

**LOOK** — Une planche de lecture photographique sur fond d’encre #14292D. Geist pour les titres, Geist Mono pour les commandes, les fichiers et les réglages. La teinte miel #FFD485 indique la zone détectée et le blanc indique la coupe. Le montage alterne une photo large, un terminal lisible, une superposition géométrique et le vrai portrait exporté.

La commande de surveillance a été exécutée depuis le dossier demo avec le modèle UltraFace RFB-320 local vérifié par PixelFlow. Le seuil vaut 0,7 et la marge 0,6. Sur cette source, UltraFace renvoie un visage. La zone extraite commence à x = 404 px et y = 17 px, pour 428 × 535 px. Le film emploie la source de 1 536 × 1 024 px et le WebP publié par le service. Les rectangles de la troisième scène sont des annotations de montage issues de la détection et du calcul de cadrage réels.

## Rejouer depuis le dépôt

Avec la version de Node et le gestionnaire épinglés par le projet, compiler le point d’entrée headless. Préparer le modèle une fois, puis lancer la surveillance.

```sh
corepack pnpm build:headless
corepack pnpm model:prepare:ultraface ./models
cd brag-output-2026-12-01-125637/demo
node ../../dist-headless/headless.js watch --config portraits.yaml
```

Dans un autre terminal ouvert dans le même dossier demo, déposer la source et consulter le WebP sous work/output.

```sh
cp ../composition/assets/images/studio.jpg work/input/
```

Le service archive l’original après publication. Arrêter la surveillance avec Ctrl+C.

## Source photographique

Le portrait fictif a été créé pour ce film avec l’outil intégré ImageGen, puis enregistré sous composition/assets/images/studio.jpg. Consigne utilisée pour la génération :

> Create one photorealistic wide landscape 3:2 editorial photograph, no montage, no text or borders. A fictional adult woman with short curly dark hair, warm complexion and an olive work jacket over a plain navy top, paused in a sunlit modern printmaking studio. Put her face at 68 percent of the image width and 43 percent of its height, an unobstructed front-facing clear face, eyes open, slight smile. Medium portrait from waist up, head is around one quarter of image height, space around the crown and above, room on the right. Rich petrol-blue wall and a few soft-focus shelves fill the left half, warm soft window light on the right. Distinct original face, no other people, no faces in background artwork, no lettering. Feels like a real understated French arts magazine portrait on color negative film. This is the source photo for a demo of automatic cropping.
