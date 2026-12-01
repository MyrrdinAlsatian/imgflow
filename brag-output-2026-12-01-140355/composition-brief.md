# Rejouer la composition de la lampe

Depuis la racine du dépôt, préparer le modèle BEN2 puis lancer le moteur headless. Une fois le modèle en cache, la recette fonctionne hors ligne.

```sh
corepack pnpm model:prepare ./models
corepack pnpm build:headless
cd brag-output-2026-12-01-140355/demo
node ../../dist-headless/headless.js watch --config pixelflow.yaml
```

Dans un autre terminal ouvert dans le même dossier demo, déposer la source.

```sh
cp lampe.jpg work/input/lampe.jpg.part
mv work/input/lampe.jpg.part work/input/lampe.jpg
```

Le fichier affiche.webp est publié dans le sous-dossier du job sous work/output. Le dossier composition/assets/stages contient les trois PNG intermédiaires et le WebP obtenu avec les quatre traitements successifs.

Le détourage utilise le modèle BEN2 local. L’ombre suit le canal alpha, avec un décalage de 48 px vers la droite et de 32 px vers le bas, un sigma de 15 px et une opacité de 0,58. Le nouveau cadre mesure 2 560 × 1 440 px. Les 1 024 premières colonnes sont entièrement transparentes avant la composition. Le fond verriere.jpg remplit ensuite le cadre avec le mode cover. Le texte « Corail » est superposé dans le film pour illustrer l’utilisation de cet espace. Le WebP livré conserve la zone libre.

**Direction artistique** — Des tons de papier et d’encre encadrent la démonstration. La même lampe garde sa position pendant la comparaison des ombres. Le damier, le guide vertical et le texte du dernier plan sont des annotations éditoriales. Musique Business Moves Vol. 10, sons Kenney.

La photo demo/lampe.jpg a été créée pour la démonstration avec l’outil intégré ImageGen, à partir de la consigne suivante.

> One premium realistic product photo, landscape 3:2. A single beautiful sculptural cordless mushroom table lamp, in warmly saturated vermilion red enamel: a wide shallow domed shade with rounded lip, a narrow sculpted neck, a gently flared broad red disc foot. Bold clear single connected silhouette. The complete isolated main object from top to foot centered in the picture and occupies about 70% of picture height, with generous clear space all around. Eye-level straight-on, red lamp switched off. Sitting on a softly weathered pale oak workbench in a French design workshop with creamy gray plaster walls and very softly out-of-focus shelving behind. No other objects in the foreground, no cord, no writing, text, brands, people, packaging, no graphic overlays. Rich realistic reflections in red lacquer, clean controlled soft side light, tactile analog product photograph. This is the before source for a real background-removal demo; original background should be genuine workshop photographic scenery, visibly different from a product catalog backdrop.
