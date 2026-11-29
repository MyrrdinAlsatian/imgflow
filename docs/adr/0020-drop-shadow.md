# Ombre portée sur le canal alpha

- Statut : accepted
- Date : 2026-11-29
- Périmètre : traitement de composition IMG-01 dans le YAML v1

## Contexte

Une image détourée peut avoir des bords semi-transparents. L’ombre doit
suivre cette silhouette et le résultat doit rester exportable dans les
formats existants.

## Décision

L’étape `drop-shadow` décale et floute le masque alpha, puis le colore et
compose l’image d’origine par-dessus. La géométrie est calculée dans le
domaine avant les allocations. Le cadre englobe l’image et le masque
augmenté d’une marge de trois sigma de chaque côté. Le décalage et la marge
respectent les limites existantes de dimensions et de pixels.

## Conséquences

L’étape peut modifier le cadrage. Le traitement utilise un masque et un
tampon RGBA à la taille du cadre. Sharp compose le résultat dans l’ordre
du pipeline. Les formats opaques utilisent les règles d’aplatissement
de leur variante.

## Vérification et retour arrière

Les tests contrôlent le placement et les valeurs alpha d’un sujet
semi-transparent, le flou sur fond transparent et le rejet d’un cadre
trop grand. Retirer l’étape conserve la géométrie antérieure pour les
prochains jobs.
