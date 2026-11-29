# ADR 0014 · Représentation commune des pipelines

- Statut : proposed
- Date : 2026-11-29
- Périmètre : validation, exécution et publication des pipelines déclaratifs après les étapes web, les étapes de composition et le cache.

## Contexte

Le YAML v1 décrit une suite d’étapes terminée par un export. L’export clone l’image finale pour chaque variante. Un catalogue peut ainsi utiliser BEN2 une seule fois pour produire un PNG, un JPEG et une miniature. En revanche, appliquer deux cadrages indépendants puis deux filigranes différents exige aujourd’hui de décrire des pipelines séparés. Le dossier surveillé et le POST HTTP utilisent déjà le même contrat de rendu. [Pipelines déclaratifs](0006-declarative-pipelines.md) · [API des jobs](0013-http-jobs.md)

## Contraintes retenues

Les nouveaux traitements utilisent d’abord le moteur linéaire et la syntaxe YAML v1. Le cache est introduit sur ce moteur. Celui-ci sert ensuite de référence pour qualifier l’exécution en branches. Dans les deux parcours, l’original est conservé et seule la réussite de toutes les sorties permet de publier le lot.

## Représentation interne proposée

Compiler les étapes v1 et les opérations déjà déclarées dans les variantes vers un graphe orienté acyclique interne. Les identifiants de nœuds et leurs connexions sont construits après lecture du YAML. Représenter les dépendances par des ports nommés. Le domaine vérifie identifiants, ports, types et cycles avant l’admission. L’application exécute les nœuds prêts. Sharp et BEN2 restent dans leurs adaptateurs. Le registre associe les identifiants à leurs contrats versionnés et le point de composition fournit les implémentations. Les schémas de configuration et les métadonnées du registre alimenteront la validation et, à terme, l’éditeur.

Chaque consommateur reçoit une référence en lecture à l’artefact produit. L’adaptateur garde la propriété des pixels et ouvre une vue indépendante pour chaque transformation. Le copyright suit sa branche jusqu’à l’encodeur. Le moteur libère l’artefact après le dernier consommateur, y compris lors d’un échec. Une sortie déclarée correspond à un nom de fichier unique dans le staging du job. Au premier échec, le rendu échoue et suit la reprise habituelle du job.

## Alternatives étudiées

Étendre les options de chaque variante prendrait peu de code pour un deuxième cadrage. Dès qu’une sous-chaîne devient commune à deux des trois variantes, il faudrait aussi représenter son partage et sa durée de vie. Exploiter deux moteurs séparés simplifierait le premier prototype de graphe mais imposerait de maintenir deux comportements pour l’orientation, les effets et les reprises.

## Conséquences et vérification

Le chargeur v1 doit préserver les valeurs par défaut, l’ordre, le XMP et les noms de fichiers. Le journal et le port de publication restent les points de reprise du lot. L’exécution parallèle ajoute un coût mémoire à mesurer sur Linux. Les premiers essais doivent comparer l’ancien rendu au nouveau à concurrence un, y compris une erreur au deuxième encodeur et un arrêt après publication. Le premier essai utilise trois variantes déjà exprimables en v1, un double d’inférence et des images de sortie décodées. La manière de décrire des suites d’étapes arbitraires propres à chaque branche reste une décision ultérieure.

## Retour arrière

Pendant la qualification, conserver le rendu linéaire comme référence et garder le YAML v1 exploitable. Pendant la bascule, le même YAML permet de sélectionner le rendu de référence. Avant tout changement de persistance, documenter le drainage des jobs et la sauvegarde du journal pour garantir leur reprise. [Incréments et stratégie de reprise](../../plans/002-moteur-de-pipelines.md)
