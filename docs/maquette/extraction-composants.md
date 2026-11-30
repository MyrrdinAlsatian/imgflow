# Extraire les composants d'une maquette

L'utilitaire [extract-components.mjs](../../scripts/extract-components.mjs) fonctionne avec Node.js 24 et ses seuls modules intégrés. Il accepte un fichier HTML ou un dossier parcouru récursivement. Il produit un dossier par fichier source, un fragment HTML par élément retenu et un index `README.md`.

```bash
node scripts/extract-components.mjs --input docs/maquette --output composants-extraits --file-name code.html
```

`--file-name` est facultatif : sans lui, tous les fichiers `.html` du dossier d'entrée sont traités. Le dossier de sortie ne doit pas déjà exister : l'utilitaire ne remplace jamais une extraction précédente. Les fichiers d'entrée ne sont pas modifiés.

Par défaut, un élément est extrait s'il porte un attribut `data-component-id`, s'il suit immédiatement un commentaire HTML ou s'il utilise la balise `section` ou `article`. Les composants imbriqués sont aussi extraits séparément. Un identifiant, puis le commentaire précédent, puis l'attribut `aria-label` ou la balise déterminent le nom dans l'index. Le commentaire `Main Content` est ignoré comme indicateur.

## Personnalisation

Créer un fichier de configuration JSON, par exemple :

```json
{
  "componentAttribute": "data-block",
  "commentPrefix": "COMPONENT:",
  "includeCommented": true,
  "tags": ["section", "article"],
  "excludeComments": ["Main Content", "Layout"]
}
```

Puis indiquer son chemin :

```bash
node scripts/extract-components.mjs --input ./maquettes --output ./extraction --config ./extraction.json
```

Chaque option est facultative :

| Option               | Valeur par défaut        | Rôle                                                                            |
| -------------------- | ------------------------ | ------------------------------------------------------------------------------- |
| `componentAttribute` | `"data-component-id"`    | Attribut d'identification ; `null` désactive ce critère.                        |
| `commentPrefix`      | `""`                     | Préfixe requis pour les commentaires retenus ; retiré du nom.                   |
| `includeCommented`   | `true`                   | Active l'extraction de l'élément suivant un commentaire retenu.                 |
| `tags`               | `["section", "article"]` | Balises toujours extraites ; `[]` désactive ce critère.                         |
| `excludeComments`    | `["Main Content"]`       | Commentaires à ignorer comme indicateurs, après suppression des espaces autour. |

Les options fournies remplacent les valeurs par défaut ; les noms inconnus et les valeurs invalides sont refusés. `node scripts/extract-components.mjs --help` rappelle les options de la commande.

## Limites

Les fragments reproduisent le HTML source et ne sont pas des pages autonomes : leurs styles, images, liens relatifs et scripts restent à fournir ou à adapter. L'utilitaire n'exécute pas le JavaScript des maquettes. Il attend des balises correctement imbriquées et explicitement fermées, sauf les éléments HTML sans fermeture comme `img` et `input` ; une structure non prise en charge arrête l'extraction avant la création du dossier de sortie. Il ne suit pas les liens symboliques lors du parcours d'un dossier.
