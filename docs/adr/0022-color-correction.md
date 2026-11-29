# Correction colorimétrique bornée

- Statut : accepted
- Date : 2026-11-29
- Périmètre : traitement IMG-03 dans le YAML v1

## Contexte

Une recette doit pouvoir ajuster les couleurs du sujet ou de l’image
composée, en gardant les bords semi-transparents disponibles pour la
composition et les exports.

## Décision

`color-correction` expose trois multiplicateurs finis compris entre 0 et 2.
La valeur 1 est neutre pour chaque réglage. L’adaptateur travaille sur le
cadre sRGB. Il ajuste la saturation autour d’un gris pondéré, puis le
contraste autour du gris moyen et enfin la luminosité. Les valeurs RVB
sont arrondies et bornées à l’intervalle des octets en fin de calcul.
Le canal alpha est conservé.

## Conséquences

L’ordre des étapes détermine quels calques sont corrigés. L’étape active
utilise un tampon RGBA du cadre courant et le réutilise pour le résultat.
Une étape dont les trois réglages sont neutres conserve le cadre courant.

## Vérification et retour arrière

Les tests relisent des pixels PNG pour contrôler les réglages neutres, la
désaturation, la saturation renforcée, les bornes RVB et la transparence.
Le chargeur refuse les valeurs hors limites en indiquant le champ YAML.
Retirer l’étape désactive la correction pour les prochains jobs.
