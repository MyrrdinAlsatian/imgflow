# Budget WebP et variantes responsive

- Statut : accepted
- Date : 2026-11-29
- Périmètre : export YAML v1, fichiers publiés et reçu HTTP

## Contexte

WEB-01 et WEB-02 relèvent d’**Optimization** et réutilisent le redimensionnement
de **Transform**. Une recette peut viser plusieurs largeurs et un poids maximal
par fichier. Le reçu HTTP précède le rendu et certaines dimensions ne sont
connues qu’après les transformations communes.

## Décision

Le budget WebP borne les octets effectivement encodés. La recherche essaie la
qualité configurée, contrôle la qualité minimale et explore l’intervalle par
dichotomie. Les essais repartent de la même image transformée. La résolution
est conservée. Si l’essai à la qualité minimale dépasse le budget, le lot
échoue selon le cycle de vie des jobs.

Les variantes responsive écrêtent les largeurs à celle de l’image transformée
et fusionnent les doublons de la recette. Le nom `hero@800w.webp` réserve
`@` aux sorties dynamiques et garde les anciens noms valides. Le fichier
`hero.webp.srcset` donne un lien stable au reçu HTTP et contient les noms
relatifs avec les largeurs encodées. Il est publié atomiquement avec les images.

## Alternatives et conséquences

Les largeurs demandées ne servent pas de descripteurs HTML, car elles peuvent
dépasser la largeur réelle. La réduction automatique de résolution ferait
varier le cadrage responsive prévu. La recherche bornée limite le coût CPU
et peut sauter des qualités intermédiaires si leur poids varie de façon
irrégulière. La compression sous budget est facultative.

## Vérification et retour arrière

Les tests vérifient le reçu, les dimensions décodées, le poids, le fichier
`srcset` et l’absence de publication si une largeur tardive échoue. Les recettes
existantes restent valides. Retirer `budget` et `widths` restaure des variantes
à qualité fixe et dimensions classiques pour les jobs suivants.
