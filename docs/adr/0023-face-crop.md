# Cadrage guidé par un visage

- Statut : accepted
- Date : 2026-11-29
- Périmètre : traitement IMG-04 dans le YAML v1

## Contexte

Le cadrage d’un portrait peut partir de la position d’un visage. Il doit
appliquer le ratio demandé et proposer un repli pour les autres images.

## Décision

L’étape `face-crop` passe une vue RGB 320 × 240 à un port de détection. En
production, UltraFace RFB-320 renvoie la boîte valide de plus fort score
au seuil configuré. Le domaine reprojette la boîte sur le cadre d’origine
et réutilise la géométrie de recadrage exacte d’`auto-crop`. Le repli
centre le cadrage au ratio demandé ou garde le cadre original.
[Contrat UltraFace et licence MIT](https://github.com/onnx/models/tree/main/validated/vision/body_analysis/ultraface)

L’adaptateur CPU charge le fichier local dont le SHA-256 est
`34cd7e60aeff28744c657de7a3dc64e872d506741de66987f3426f2b79f88017`.
Le service ouvre la session uniquement si une recette utilise l’étape.
La commande `model:prepare:ultraface` télécharge et vérifie cet artefact
dans le même répertoire de cache que BEN2.
Les inférences BEN2 et UltraFace partagent la même file de concurrence un.
Le projet déclare directement la version d’ONNX Runtime déjà verrouillée
pour Transformers.js.

## Conséquences et vérification

Un portrait de groupe est cadré sur un seul visage. Le modèle opère à faible
résolution. Les tests avec un double couvrent le positionnement, la
transparence, les deux replis et l’absence de modèle. L’inférence avec le
fichier réel est vérifiée séparément. Retirer l’étape supprime la dépendance
au modèle pour la recette.
