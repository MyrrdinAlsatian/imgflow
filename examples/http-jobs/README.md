# Envoyer une image et choisir sa recette

Cet exemple utilise les images de test du dépôt. Le service écoute sur
`127.0.0.1:8081` et écrit dans `data/http-jobs-example/`. Aucun modèle
d’inférence n’est nécessaire.

## Démarrer le service

Depuis la racine du dépôt, avec les dépendances installées, lance les
commandes suivantes.

```powershell
corepack pnpm build
node dist/main.js admin validate ./examples/http-jobs/pipelines.yaml
node dist/main.js watch --config ./examples/http-jobs/pipelines.yaml
```

Si le port est occupé, modifie `settings.http.port` dans [le YAML](pipelines.yaml)
puis reporte la même valeur dans `$base` ci-dessous.

## Envoyer un job, suivre son état et télécharger ses sorties

Dans un second terminal PowerShell, depuis la racine du dépôt, exécute ce
bloc. Change `$options` pour essayer un autre mode.

Le [YAML de l’exemple](pipelines.yaml) déclare les presets `gallery` et
`square`. L’URL cible le pipeline `photos` pour le stockage des jobs.

| Fichier                                        | Recette appliquée                                 | Sorties                      |
| ---------------------------------------------- | ------------------------------------------------- | ---------------------------- |
| [preset.json](preset.json)                     | Preset `gallery` avec un JPEG à qualité 85        | `photo.webp`, `preview.jpg`  |
| [preset-overrides.json](preset-overrides.json) | Même preset avec le JPEG à qualité 55 pour ce job | `photo.webp`, `preview.jpg`  |
| [inline.json](inline.json)                     | Recadrage carré de 48 × 48 px et filigrane `logo` | `card.webp`, `manifest.json` |
| [square.json](square.json)                     | Preset `square` avec un recadrage de 192 × 192 px | `square.webp`                |

```powershell
$base = 'http://127.0.0.1:8081'
$options = './examples/http-jobs/preset-overrides.json'
$curlOptions = @('--silent', '--show-error', '--fail-with-body', '--max-time', '10')
if ($env:PIXELFLOW_HTTP_TOKEN) {
    $curlOptions += @('-H', "Authorization: Bearer $env:PIXELFLOW_HTTP_TOKEN")
}

$catalog = curl.exe @curlOptions "$base/presets"
if ($LASTEXITCODE -ne 0) { throw "La liste des presets est indisponible. $catalog" }
($catalog | ConvertFrom-Json).presets | Format-Table id, outputs

$capabilities = curl.exe @curlOptions "$base/capabilities"
if ($LASTEXITCODE -ne 0) { throw "Le catalogue des étapes est indisponible. $capabilities" }
($capabilities | ConvertFrom-Json).steps | Format-Table type, inline

$receipt = curl.exe @curlOptions "$base/pipelines/photos/jobs" `
    -F 'image=@./tests/fixtures/oriented.jpg;type=image/jpeg' `
    -F "options=@$options;type=application/json"
if ($LASTEXITCODE -ne 0) { throw "L’envoi a échoué. $receipt" }
$job = $receipt | ConvertFrom-Json
$job | Select-Object jobId, status, statusUrl, estimatedProcessingMs

for ($attempt = 0; $attempt -lt 40; $attempt++) {
    $reply = curl.exe @curlOptions "$base$($job.statusUrl)"
    if ($LASTEXITCODE -ne 0) { throw "Le suivi a échoué. $reply" }
    $status = $reply | ConvertFrom-Json

    if ($status.status -in @('published', 'completed')) { break }
    if ($status.status -in @('failed', 'cancelled')) {
        throw "Le job $($job.jobId) est dans l’état $($status.status)."
    }
    Start-Sleep -Milliseconds 250
}
if ($status.status -notin @('published', 'completed')) {
    throw "Le job est toujours dans l’état $($status.status). Relance le GET $($job.statusUrl)."
}

$downloads = "./data/http-jobs-example/downloads/$($job.jobId)"
New-Item -ItemType Directory -Force -Path $downloads | Out-Null
foreach ($output in $status.outputs) {
    $destination = Join-Path $downloads $output.name
    curl.exe @curlOptions --output $destination "$base$($output.url)"
    if ($LASTEXITCODE -ne 0) { throw "Le téléchargement de $($output.name) a échoué." }
    Get-Item -LiteralPath $destination
}
```

Le `202 Accepted` confirme l’admission du job. Les liens du reçu indiquent
les sorties prévues. Utilise les liens du suivi dès que le job atteint
`published` ou `completed`. Pour la recette inline, le service résout
`logo` dans `resources` et conserve une copie du filigrane avec la recette.
Si un jeton est configuré côté serveur, définis aussi
`PIXELFLOW_HTTP_TOKEN` dans le terminal client.

En cas d’échec de rendu, le diagnostic est dans
`data/http-jobs-example/failed/<jobId>/error.json`. Pour arrêter le service,
utilise Ctrl+C dans le premier terminal. Le journal permet de retrouver
les jobs au prochain démarrage.

[Contrat HTTP et limites des recettes](../../docs/configuration.md#choisir-la-recette-avec-un-envoi-multipart)

## Envoyer une série d’images

Avec le même service et les variables PowerShell du bloc précédent,
lance l’[exemple catalogue](batch-align.json).

```powershell
$receipt = curl.exe @curlOptions "$base/batches" `
    -F 'images=@./tests/fixtures/oriented.jpg;type=image/jpeg' `
    -F 'images=@./tests/fixtures/transparent.png;type=image/png' `
    -F 'options=@./examples/http-jobs/batch-align.json;type=application/json'
if ($LASTEXITCODE -ne 0) { throw "L’envoi du lot a échoué. $receipt" }
$batch = $receipt | ConvertFrom-Json
$reply = curl.exe @curlOptions "$base$($batch.statusUrl)"
if ($LASTEXITCODE -ne 0) { throw "Le suivi du lot a échoué. $reply" }
$state = $reply | ConvertFrom-Json
$state.progress.steps | Format-Table id, status, processed, total, failed, currentImage
$state.outputs
```

Le suivi renvoie les liens vers `0001.webp`, `0002.webp` et
`manifest.json` après publication.
[L’exemple avec planches-contact](batch-contact-sheet.json) ajoute deux
pages WebP et une étape `contact-sheet` visible dans le suivi. Utilise ce
fichier dans le champ `options` pour l’essayer.
[Contrat HTTP des séries](../../docs/configuration.md#traiter-une-série-par-http)
