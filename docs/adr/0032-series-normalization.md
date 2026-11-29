# Normalisation d’une série

- Statut : accepted
- Date : 2026-11-29
- Périmètre : BAT-01

## Décision

La commande `batch normalize` reçoit un document YAML v1 avec une liste
ordonnée de sources et la géométrie commune du cadre. Elle réutilise la
détection du premier plan et le repère UltraFace des pipelines. Une
image est orientée, recadrée autour de son sujet, redimensionnée sans
déformation puis placée sur le cadre en respectant les marges. Le choix
du repère du visage est facultatif.

La commande rend une image à la fois. Un échec lié à une source figure
dans le manifeste et la série continue. Un échec de stockage ou un
arrêt avant publication interrompt le lot. Les fichiers et le manifeste
sont réunis dans un dossier de préparation local puis publiés par
renommage vers un sous-dossier propre à cette exécution.

## Conséquences

Les fichiers gardent le rang de la source et un échec laisse un rang
absent dans les sorties. Les originaux ne sont jamais déplacés. Après
un arrêt brutal, le dossier de préparation peut subsister. Le résultat
est considéré publié lorsque le sous-dossier final est visible.

Les tests vérifient les dimensions, les proportions, les marges,
l’ordre, l’échec partiel et le repère de visage avec un double du port
d’inférence.
