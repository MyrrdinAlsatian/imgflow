# Zone réservée au texte

- Statut : accepted
- Date : 2026-11-29
- Périmètre : traitement IMG-05 dans le YAML v1

## Contexte

Les visuels destinés à accueillir un titre ont besoin d’une bande libre
prévisible. Les cheveux, les ombres et les autres pixels de faible opacité
doivent rester du côté du sujet.

## Décision

`reserve-text-area` délimite le sujet à partir de tous les pixels d’alpha
non nul à la résolution source. Le domaine recherche le plus petit cadre
au ratio exact qui contient le sujet et la bande demandée. La bande
occupe une fraction de l’axe choisi, arrondie au pixel supérieur. Le
sujet est centré dans la partie restante et garde sa résolution.

L’adaptateur applique la géométrie et remplit le cadre avec un fond
transparent ou une couleur unie. Un cadre opaque ou entièrement transparent
est pris dans son intégralité. Une dimension ou une surface trop grande
fait échouer l’étape avant l’allocation du cadre de sortie.

## Vérification et retour arrière

Les tests vérifient les quatre côtés, le ratio, les pixels très peu
opaques, la composition sur un fond uni et le rejet des contraintes
impossibles. Le plan reste exprimé dans le YAML v1. Retirer l’étape restaure
le cadre issu des transformations précédentes pour les prochains jobs.
