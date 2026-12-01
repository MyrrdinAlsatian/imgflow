# Présentation et reproduction de la démonstration

**LOOK** — Encre bleu nuit #1A222D, papier crème #FAF4E7, accent pêche #FFAA85. Les caractères Geist composent les titres et Geist Mono présente les commandes. L’affiche Équinoxe a été dessinée pour la démo. L’entrée PNG et les deux fichiers servis par HTTP sont conservés dans composition/assets/images.

Les cinq plans montrent le rôle de PixelFlow, la commande de démarrage, la soumission par HTTP, le suivi du job et les sorties finales. La configuration active aussi un dossier surveillé. Les extraits de réponse correspondent à une exécution réelle sur une instance locale isolée. La notation {id} du film désigne le jobId renvoyé par le service. Le contrôle par GET a retourné completed. Les deux téléchargements ont répondu 200 avec les types image/webp et image/jpeg.

## Rejouer le parcours

Depuis la racine du dépôt, compiler la variante headless. Se placer dans le dossier de démonstration pour lancer le service configuré sur la boucle locale.

```sh
corepack pnpm build:headless
cd brag-output-2026-12-01-134333/demo
node ../../dist-headless/headless.js watch --config pixelflow.yaml
```

Dans un autre terminal, depuis la racine du dépôt, envoyer le PNG. Le service accepte également les fichiers déposés dans demo/work/input.

```sh
cd brag-output-2026-12-01-134333/composition/assets/images
base=http://127.0.0.1:18746
receipt=$(curl -fsS "$base/pipelines/studio/jobs" \
  -H 'Content-Type: image/png' --data-binary @orbite.png)
status_path=$(printf '%s' "$receipt" | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).statusUrl')
curl -fsS "$base$status_path"
```

Relancer la dernière commande jusqu’au statut completed, puis télécharger les sorties dans un nouveau dossier.

```sh
result_dir=$(mktemp -d)
curl -f "$base$status_path/outputs/galerie.webp" -o "$result_dir/galerie.webp"
curl -f "$base$status_path/outputs/apercu.jpg" -o "$result_dir/apercu.jpg"
```

La commande Ctrl+C dans le premier terminal arrête le service. La recette de démonstration est demo/pixelflow.yaml.
