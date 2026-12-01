# Étape d’aperçu WebP LQIP

- Statut : accepted
- Date : 2026-12-02
- Périmètre : WEB-03

## Décision

Une recette v1 peut contenir une étape `lqip` avant son export terminal.
L’étape encode `lqip.webp` depuis une copie de l’image courante. Le même
encodeur WebP sert aux variantes d’export et à l’aperçu. La zone par défaut
mesure 24 × 24 pixels et la qualité WebP vaut 35. Chaque côté est limité
à 128 pixels et le redimensionnement préserve les proportions.

## Conséquences

Les moteurs linéaire et graphe placent le fichier dans le lot publié. Le
manifeste facultatif le décrit comme une image et le reçu HTTP annonce son
lien dès l’admission. Le nom est réservé à l’étape quand elle est déclarée.
Un échec de rendu suit la politique de reprise du lot. Les tests HTTP couvrent
la publication et les dimensions de l’aperçu pour les deux moteurs.
