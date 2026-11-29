# Palette des couleurs dominantes dans le manifeste

- Statut : accepted
- Date : 2026-11-29
- Périmètre : analyse des variantes encodées d’un export YAML v1

## Contexte

WEB-05 demande une palette pour chaque image publiée. Le redimensionnement,
les effets et l’aplatissement de la transparence peuvent modifier les couleurs
entre deux variantes du même lot.

## Décision

L’option `palette` sur un export avec `manifest: true` ajoute un tableau
facultatif à chaque entrée image du manifeste v1. L’adaptateur réutilise
l’échantillon sRGB RGBA de 100 pixels au plus sur le grand côté utilisé par
ThumbHash si les deux analyses sont activées.

Le domaine regroupe les pixels par tranches de huit niveaux sur chaque
canal sRGB. Il trie les groupes par somme d’opacité et utilise une moyenne
pondérée pour restituer chaque couleur. En cas d’égalité, l’ordre croissant
des groupes RVB départage les couleurs. Le nombre de couleurs est borné et
les pixels entièrement transparents sont ignorés.

`palette.format` sélectionne la notation CSS du tableau. La conversion vers
`rgb`, `hsl` ou `oklch` intervient après le calcul et le classement en sRGB.
L’hexadécimal reste la valeur par défaut des recettes YAML v1.
La sortie OKLCH repose sur les matrices Oklab pour le sRGB linéaire.
[Matrices Oklab](https://bottosson.github.io/posts/oklab/#converting-from-linear-srgb-to-oklab)

## Conséquences

Le calcul reste déterministe et borné par la taille de l’échantillon. Les
couleurs proches de part et d’autre d’une tranche peuvent occuper deux
entrées. La palette dépend du fichier encodé, notamment de la compression
et du fond choisi pour le JPEG. Elle est publiée atomiquement avec le lot.

## Vérification et retour arrière

Les tests couvrent le classement par opacité, les couleurs invisibles, les
égalités, la validation YAML et le téléchargement du manifeste d’un WebP
transparent et d’un JPEG aplati. Retirer l’option `palette` désactive
l’analyse pour les prochains jobs.
