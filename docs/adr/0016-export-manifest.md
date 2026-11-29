# Manifeste d’export

- Statut : accepted
- Date : 2026-11-29
- Périmètre : inventaire des fichiers publiés par un export YAML v1

## Contexte

WEB-04 doit permettre à un client de retrouver les noms, dimensions et poids
des fichiers qui résultent d’un job. Les largeurs responsive et le poids WebP
peuvent varier selon l’image. L’inventaire doit rester consultable après
redémarrage du service.

## Décision

L’option `manifest: true` sur l’export active le fichier réservé
`manifest.json`. Son schéma versionné associe un nom relatif et un poids en
octets à chaque image ou fichier `srcset`, avec les dimensions encodées
pour les images. Le renderer collecte les dimensions auprès de l’encodeur,
mesure les fichiers finis dans le staging et écrit le manifeste avant de
remettre le lot à la publication atomique.

Le reçu HTTP annonce l’URL stable du manifeste lorsque la recette le demande.
Le suivi et le téléchargement continuent de lire les fichiers publiés sur
disque. Les recettes existantes peuvent activer l’inventaire pour les
prochains jobs.

## Alternatives et conséquences

Recalculer l’inventaire à chaque consultation HTTP coûterait des lectures et
l’accès serait réservé aux clients HTTP. Avec un fichier publié dans le lot,
le même document est disponible sur disque et par l’API. Une erreur
d’inventaire échoue avant la publication du lot. Le journal SQLite conserve
le suivi du job et le manifeste décrit ses fichiers.

## Vérification et retour arrière

Les tests comparent les noms, tailles et dimensions du manifeste aux fichiers
téléchargés. Ils vérifient aussi le rejet du téléchargement après un échec
tardif de l’export. Retirer `manifest: true` désactive sa génération pour les
prochains jobs. Les manifestes déjà publiés restent accessibles.
