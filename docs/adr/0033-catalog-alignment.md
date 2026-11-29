# Alignement d’un catalogue

- Statut : accepted
- Date : 2026-11-29
- Périmètre : BAT-02

## Décision

`batch align` reprend le contrat de série et mesure le premier plan de
chaque source dans l’ordre déclaré. Le rapport le plus contraignant
entre la zone de contenu et les dimensions maximales définit l’échelle
commune. Le placement par défaut centre horizontalement chaque sujet
et place sa boîte sur la limite inférieure de la zone de contenu. Les
placements centré et guidé par un visage réutilisent le même rendu.

La mesure et le rendu se font en deux passages séquentiels. Seules les
mesures et les signatures de fichiers sont conservées entre les passages.
Une source qui change pendant la mesure ou le rendu, ou entre les deux,
est signalée comme en échec. Les autres sources gardent l’échelle
calculée à partir des mesures obtenues.

## Conséquences

Les tailles relatives sont exprimées en pixels des sources. Le plan
commun respecte les marges et conserve les proportions aux arrondis
de pixels près. Le manifeste garde l’ordre, le facteur d’échelle et
l’alignement du lot. Le dossier complet utilise le même mécanisme de
publication que la normalisation de série.
