# Composition du fond

- Statut : accepted
- Date : 2026-11-29
- Périmètre : traitement IMG-02 dans le YAML v1

## Contexte

Un sujet détouré doit pouvoir être posé sur un fond uniforme ou une image.
Cette opération intervient sur le cadre courant, après les transformations
qui doivent préserver l’alpha du sujet.

## Décision

`compose-background` accepte un fond `color` ou `image`. Un fond uni
aplatit les pixels sur la couleur choisie. Pour un fond image, Sharp applique
l’orientation EXIF puis ajuste l’image au cadre avec `cover` ou `contain`.
La composition place le sujet par-dessus le fond, en tenant compte de son
alpha. Le chemin du fond image est résolu par rapport au fichier YAML.

## Conséquences

Le cadre conserve ses dimensions. Un fond uni le rend opaque. Un fond image
peut conserver des zones transparentes, y compris dans les marges de
`contain`. La composition sur image matérialise les deux calques. Une
ressource absente ou illisible fait échouer l’étape avant l’export.

## Vérification et retour arrière

Les tests vérifient les pixels semi-transparents du sujet, les deux modes
d’ajustement et l’absence de sortie quand le fichier de fond manque.
Retirer l’étape restaure le cadre issu des transformations précédentes
pour les prochains jobs.
