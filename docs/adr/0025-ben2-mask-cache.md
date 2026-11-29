# Cache des masques BEN2

- Statut : accepted
- Date : 2026-11-29
- Périmètre : premier lot d’ENG-02 sur le moteur linéaire YAML v1

## Contexte

Deux jobs peuvent présenter les mêmes pixels à BEN2 et produire des
variantes différentes. Le masque peut être réutilisé avant l’application
de l’alpha et de la politique d’export de chaque job.

## Décision

Le point d’entrée du watcher enveloppe le port `BackgroundRemover` dans un
cache disque si le YAML active `settings.maskCache`. La clé SHA-256 inclut
la version du calcul, les dimensions et les octets RGB envoyés au modèle.
Elle inclut aussi les empreintes des poids et configurations BEN2, les
versions de Transformers.js et ONNX Runtime et les paramètres CPU de
la session. Les traitements amont, dont un éventuel filigrane, influencent
la clé par les pixels qu’ils produisent.

Le cache vérifie la longueur et la somme de chaque masque. Une écriture
temporaire est publiée par renommage. Le verrou du répertoire d’état
réserve le cache à un service. Dans le service, les accès disque passent
par une file séquentielle et les demandes simultanées de la même clé
partagent une inférence. Chaque consommateur reçoit sa propre copie.

## Conséquences

Le cache a sa propre rétention par âge, octets et nombre d’entrées.
Une entrée expirée ou corrompue est recalculée. Un échec d’inférence
se propage au job et une indisponibilité du cache laisse BEN2 traiter
l’image. La préparation de la session lit les fichiers du modèle pour
calculer leur empreinte. Les jobs conservent leurs UUID, leurs lots et
leur publication atomique.

## Vérification et retour arrière

Les tests utilisent un double de BEN2 pour comparer les fichiers finaux
avec et sans cache, contrôler deux publications pour une inférence, et
exercer la réouverture, la corruption et la rétention. Sur un essai local
sous Windows CPU, l’export WebP qualité 70 a pris 11 544 ms sans cache et
171 ms après un premier export qualité 85. Les fichiers qualité 70 étaient
identiques octet pour octet. Les durées couvrent le rendu après ouverture
du modèle et constituent un point de mesure local.

Retirer `settings.maskCache` au redémarrage désactive le cache.
