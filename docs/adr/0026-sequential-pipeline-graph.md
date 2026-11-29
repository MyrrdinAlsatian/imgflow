# Exécution séquentielle du graphe v1

- Statut : accepted
- Date : 2026-11-29
- Périmètre : qualification du premier incrément d’ENG-01

## Contexte

Le moteur à branches doit traiter les recettes v1 déjà utilisées par le
watcher et l’API. Cette qualification concrétise le cas d’un tronc commun
et de plusieurs variantes d’[ADR 0014](0014-graphe-de-pipeline.md).

## Décision

Le compilateur part d’un port source, construit une chaîne de transformations,
puis un nœud par variante. Un nœud final collecte les fichiers et génère le
manifeste lorsqu’il est activé. Les références typées pointent vers des
producteurs antérieurs dans l’ordre de compilation.

L’application exécute les nœuds séquentiellement pour chaque job. Elle
libère les références aux cadres une fois leurs consommateurs terminés.
L’adaptateur Sharp réutilise les opérations de la référence linéaire et
chaque encodeur travaille sur un clone. Le XMP fait partie du cadre
interne et suit la branche jusqu’à l’encodage.

## Conséquences

`settings.pipelineEngine: graph` sélectionne ce parcours pour
`watch --config` et ses jobs HTTP. La valeur par défaut `linear` fournit
le rendu de référence. L’arrêt au premier échec et la publication par
lot passent par la gestion de jobs existante. Le parallélisme des nœuds
et leurs événements de journal relèvent du prochain incrément après
mesures Linux.

## Vérification et retour arrière

Les huit fichiers YAML Docker et une recette réunissant budget WebP,
responsive, copyright et manifeste sont comparés sur les mêmes entrées.
Un double BEN2 compte les appels. Les tests vérifient le nettoyage après
l’échec d’un encodeur et simulent la reprise aux points de contrôle après
publication, avec archivage et un seul lot par job.

Remettre `pipelineEngine: linear` au redémarrage sélectionne la référence.

La [recette d’exemple](../../examples/pipeline-graph.yaml) partage
l’orientation et le redimensionnement entre un groupe WebP responsive,
un aperçu JPEG et une miniature WebP. [Lancer l’exemple](../configuration.md#moteur-séquentiel-à-branches)
