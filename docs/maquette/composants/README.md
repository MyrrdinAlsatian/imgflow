# Composants des maquettes

Ce dossier distingue les composants réutilisables des fragments extraits des écrans. Les fragments sont des instantanés HTML des maquettes, pas des composants applicatifs : ils peuvent contenir des données d'exemple et des variantes propres à leur écran.

## Composants réutilisables

Les fichiers à la racine constituent le catalogue commun. Réutiliser ces versions comme point de départ plutôt que de recopier un extrait d'écran.

| Composant | Fichier |
| --- | --- |
| Badges d'erreur, de statut et de succès | [badge](badge.html) |
| Boutons avec icône, principal et secondaire | [button-icon](button-icon.html) · [button-primary](button-primary.html) · [button-secondary](button-secondary.html) · [button-with-icon](button-with-icon.html) |
| Onglets avec icône | [tabs-with-icon](tabs-with-icon.html) |

## Fragments par écran

Chaque dossier contient les extraits conservés pour un écran. Les exemples d'un même composant dans différents états sont regroupés dans un fichier de famille ; un commentaire indique le nom de chaque extrait d'origine. Ces fichiers présentent plusieurs exemples successifs : choisir l'exemple voulu plutôt que de copier tout le fichier. Les composants imbriqués restent aussi présents dans les extraits plus larges. Les numéros manquants correspondent aux doublons supprimés ou aux exemples regroupés.

Exemples regroupés : [badges](badge.html), [lignes de jobs](pixelflow_suivi_du_pipeline_aper_u_1/job-row-states.html), [cartes Kanban](pixelflow_vue_kanban_du_pipeline/kanban-card-states.html) et [images avant/après](pixelflow_playground_test_comparaison/image-comparison-states.html).

| Écran | Maquette source | Extraits |
| --- | --- | ---: |
| Détails de la photo et métadonnées | [code.html](../pixelflow_d_tails_de_la_photo_et_m_tadonn_es/code.html) · [fragments](pixelflow_d_tails_de_la_photo_et_m_tadonn_es/) | 9 |
| Éditeur graphique de pipelines | [code.html](../pixelflow_pipelines_diteur_graphique/code.html) · [fragments](pixelflow_pipelines_diteur_graphique/) | 19 |
| Éditeur visuel YAML | [code.html](../pixelflow_pipelines_diteur_visuel_yaml/code.html) · [fragments](pixelflow_pipelines_diteur_visuel_yaml/) | 11 |
| Playground de comparaison | [code.html](../pixelflow_playground_test_comparaison/code.html) · [fragments](pixelflow_playground_test_comparaison/) | 8 |
| Paramètres des modèles IA et de la concurrence | [code.html](../pixelflow_settings_mod_les_ia_concurrence/code.html) · [fragments](pixelflow_settings_mod_les_ia_concurrence/) | 5 |
| Configuration du stockage S3 | [code.html](../pixelflow_storage_configuration_s3_destinations/code.html) · [fragments](pixelflow_storage_configuration_s3_destinations/) | 7 |
| Suivi du pipeline — aperçu 1 | [code.html](../pixelflow_suivi_du_pipeline_aper_u_1/code.html) · [fragments](pixelflow_suivi_du_pipeline_aper_u_1/) | 21 |
| Suivi du pipeline — aperçu 2 | [code.html](../pixelflow_suivi_du_pipeline_aper_u_2/code.html) · [fragments](pixelflow_suivi_du_pipeline_aper_u_2/) | 5 |
| Vue Kanban du pipeline | [code.html](../pixelflow_vue_kanban_du_pipeline/code.html) · [fragments](pixelflow_vue_kanban_du_pipeline/) | 15 |

Les éléments communs aux deux aperçus du suivi sont dans le [dossier de l'aperçu 1](pixelflow_suivi_du_pipeline_aper_u_1/). Le bouton identique des deux éditeurs de pipelines est dans le [dossier de l'éditeur graphique](pixelflow_pipelines_diteur_graphique/02-button-with-icon.html). Les maquettes sources restent complètes.

Les fragments ne sont pas des pages autonomes : ils utilisent Tailwind CSS, sa configuration, les polices et les icônes Material Symbols de leur maquette source. Les styles spécifiques et les scripts d'interaction restent dans cette maquette ; certains identifiants, liens et chemins peuvent nécessiter une adaptation. Les images externes nécessitent un accès réseau.
