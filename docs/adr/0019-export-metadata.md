# Métadonnées des variantes

- Statut : accepted
- Date : 2026-11-29
- Périmètre : politique des métadonnées pour les variantes YAML v1

## Contexte

WEB-06 étend la politique des exports web. Une même recette peut diffuser une
variante avec un copyright XMP et une autre dont le client exige le retrait.
Les coordonnées GPS, le nom d’auteur et les autres métadonnées de la source
restent dans l’original.

## Décision

Les encodeurs utilisent le retrait de métadonnées de Sharp. Le champ
`metadata` accepte `copyright` (par défaut) et `strip`. La mention de
l’étape `copyright` alimente `dc:rights`. En son absence, la description
XMP `dc:description` contient « Processed with PixelFlow ». Le mode `strip`
omet l’ensemble du XMP généré, y compris avec un export responsive ou
un budget WebP. [Options d’export Sharp](https://sharp.pixelplumbing.com/api-output/)
[Champs XMP Dublin Core](https://developer.adobe.com/xmp/docs/xmp-namespaces/dc/)

L’encodeur AVIF peut transférer l’orientation EXIF dans le conteneur même
après retrait du bloc EXIF. Lorsqu’une orientation subsiste à l’export AVIF,
l’adaptateur reconstruit le cadre à partir des pixels. L’étape `normalize`
reste responsable de la rotation avant l’encodage.

## Vérification et conséquences

Les tests génèrent une source JPEG avec EXIF GPS, orientation, profil ICC et
XMP. Ils relisent les quatre formats encodés, contrôlent le maintien de la
mention demandée, puis comparent leurs dimensions et leur poids au manifeste.
La reconstruction des pixels ajoute un tampon RGBA pour un AVIF dont le cadre
porte encore une orientation. Les recettes existantes conservent le
copyright configuré.
