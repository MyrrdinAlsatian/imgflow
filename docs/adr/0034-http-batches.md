# Dépôt HTTP des séries

- Statut : accepted
- Date : 2026-11-29
- Périmètre : accès HTTP aux modes BAT-01 et BAT-02

## Décision

Le service accepte plusieurs images ordonnées via `POST /batches`.
Les options reprennent la géométrie de la CLI. L’API contrôle les champs
et le décodage des images avant l’admission. Les fichiers sont nommés
par leur rang. Les options et la génération UltraFace éventuelle sont
persistées avec la requête. Le service partage la file de rendu et la
file d’inférence des pipelines.

La réception et la publication forment deux écritures atomiques sur
le stockage local. Le service expose le répertoire d’admission seulement
après synchronisation de ses fichiers. Au démarrage, il y retrouve les
lots qui restent à rendre. Le rendu réutilise celui de la CLI et
publie le manifeste, les images et les compteurs ensemble.

## Conséquences

Les séries se suivent et se téléchargent sur `/batches/{id}`. Le dépôt
ne dépend pas d’un preset image ou d’un dossier surveillé. L’état batch
est conservé dans un sous-dossier dédié de `settings.stateDirectory`.
Un lot interrompu avant publication est exécuté depuis ses entrées
stockées au prochain démarrage. Un lot publié reste téléchargeable
avec le même identifiant.

Le suivi expose un point de progression par tentative. Les mesures,
les rendus et la publication ont leurs propres compteurs. Le service
remplace le point de progression en cours par renommage atomique.
Le point de progression final rejoint le manifeste au moment où le
lot devient visible. La reprise crée une nouvelle tentative et les
compteurs suivent les étapes de cette tentative.
