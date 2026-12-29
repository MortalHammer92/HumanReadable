<p align="center"><img src="assets/logo.png" alt="Logo HumanReadable" width="128"></p>

# HumanReadable

> Vérifie que le code — surtout le code écrit par une IA — reste lisible et cohérent pour un humain, et corrige ce qui peut l'être sans risque.

[English](README.md)

![Un fichier écrit par une IA passe de 62 à 92 sur 100 en un clic, puis à 100 quand les nombres ont un nom](assets/demo.gif)

HumanReadable est une extension VS Code, un outil en ligne de commande, un serveur de langage et un
serveur MCP pour les agents IA. Ses règles sont simples et prévisibles (aucune IA dedans) : chaque alerte
s'explique et donne le même résultat à chaque fois. Ce n'est **pas** un outil pour cacher qu'un code vient
d'une IA : son but est un code qu'une personne peut lire, comprendre et maintenir.

**Langages :** Python, JavaScript, TypeScript, Ruby (et vues ERB), Java, C#, PHP, Go, C, C++, MQL5, Rust, Kotlin, Swift.
Toutes les vérifications marchent partout. Les corrections automatiques varient selon le langage : HumanReadable ne propose que celles qu'il sait vérifier.

## Vos IA gardent le code propre toutes seules

Cliquez une fois sur **Connect** dans l'onglet *Project*. HumanReadable montre ce qu'il va ajouter, puis :

- **un simple message suffit :** « Regarde ce que dit HumanReadable et fais ton diagnostic. » L'IA dit ce qui compte et
  ce qu'il vaut mieux laisser, sans rien modifier. Vous choisissez ; elle corrige, vérifie et raconte, quelques fichiers à la fois ;
- **elles savent où regarder :** `.humanreadable/diagnosis.md` dit quels fichiers, pourquoi et comment les corriger. Une
  courte note dans `AGENTS.md`, `CLAUDE.md` et `GEMINI.md` y renvoie ;
- **elles vérifient leurs propres changements :** après chaque modification, Claude Code, Codex, Copilot et Gemini
  n'entendent parler que des problèmes *ajoutés par cette modification*, une seule fois. Il faut Node.js.

Rien de tout cela n'entre dans vos commits, à part la note, et *Disconnect* retire tout. Codex demande d'approuver la
vérification la première fois (`/hooks`).

## Règles

| Règle | Ce qu'elle signale |
|---|---|
| `HR001 long-function` | Fonctions de plus de 40 lignes de code (réglable ; ni commentaires, ni lignes vides, ni documentation). Les blocs de test `describe`/`it` sont ignorés |
| `HR002 deep-nesting` | Code imbriqué sur plus de 3 niveaux dans une fonction. Les chaînes `else if` ne comptent pas |
| `HR003 vague-name` | Noms qui ne disent rien : `data`, `result`, `tmp`, `result2`, `df`, `processData`. Les noms courts connus (`i`, `x`, `e`, `id`) passent |
| `HR004 magic-number` | Nombres écrits en dur dans la logique (`subtotal * 0.2`). Un nombre nommé sur place (`VAT_RATE = 0.2`), un tableau de valeurs, un masque de bits ou un code HTTP passe |
| `HR005 redundant-comment` | Commentaires qui répètent le code (`# increment i`). Ceux qui expliquent *pourquoi* restent |
| `HR101 naming-style` | Un style de nom que le langage ou le projet n'utilise pas (`userName` en Python, `get_userName`) |
| `HR102 mixed-language` | Noms en français dans du code en anglais, ou l'inverse, et noms qui mélangent les deux (`get_prix`) |
| `HR103 duplicate-code` | Fonctions identiques à une autre fonction du projet, sous d'autres noms |
| `HR104 duplicate-markup` | Blocs HTML répétés dans plusieurs vues ERB, à mettre dans un partiel |

## Dans VS Code

- Les problèmes sont soulignés pendant la frappe ; la barre d'état affiche le score du fichier sur 100.
- L'ampoule propose chaque correction ; **Fix All Safe Issues in File** les applique toutes ; le réglage
  `humanreadable.fixOnSave` les applique à chaque enregistrement.
- **Show Project Report** : score du projet et fichiers à revoir en premier.
- **Clean Project** : fichiers et fonctions inutilisés, supprimés en un commit git après confirmation.
- Refactorisations avec aperçu : mettre un nombre dans une constante nommée, extraire un bloc HTML répété
  dans un partiel, harmoniser les noms.

### Le panneau

Il s'ouvre à droite, à côté de votre agent IA. Cliquez sur l'icône HumanReadable en haut à droite de l'éditeur.

- **File** : le score du fichier ouvert et celui qu'il aura après un clic sur **Fix**. Chaque problème montre le code
  avant et après. **Undo** annule en un clic.
- **Let Claude fix** : ce que des règles ne savent pas corriger (un bon nom, une fonction à découper) part directement
  dans Claude Code, qui se met au travail dans un terminal. Sans la commande `claude`, le message est écrit dans son
  panneau et il reste à appuyer sur Entrée. **Copy for another AI** donne les mêmes consignes à coller dans Codex,
  Gemini ou Copilot.
- **Project** : une carte des dossiers, où la taille est la quantité de code et le rouge signale un code difficile à
  lire. **Changed files** limite tout à ce qui vient d'être écrit, pour le voir et le corriger.
- **Cleanup** : les fichiers et fonctions inutilisés, du plus sûr au plus incertain.

Les gros projets restent fluides : l'analyse du projet tourne en arrière-plan, garde le résultat de chaque
fichier d'une session à l'autre et ne réanalyse que les fichiers modifiés. Les fichiers générés, minifiés ou
très gros sont mis de côté.

## En ligne de commande

```bash
humanreadable scan [chemin]     # tous les problèmes (code de sortie 1 s'il y en a) --format text|json|sarif|agent
humanreadable fix [chemin]      # corrections sûres ; --dry-run --diff pour les prévisualiser
humanreadable report [chemin]   # score sur 100 et fichiers à revoir en premier
humanreadable clean [chemin]    # code et données inutilisés ; --apply supprime la partie sûre en un commit
humanreadable init [chemin]     # apprend le style de noms et la langue du projet dans .humanreadable.json
humanreadable lsp               # serveur de langage pour Neovim, Helix, Zed, Sublime…
humanreadable mcp               # serveur MCP pour Claude Code, Codex, Gemini CLI, Copilot
```

### Corrections sûres

Comme le `-a` de RuboCop, `fix` n'applique que des changements qui gardent exactement le comportement du
programme, vérifie que chaque fichier se lit toujours ensuite, et ne supprime jamais un commentaire :
supprimer un commentaire qui répète le code (HR005), renommer une variable locale dans le bon style
(HR101), aplatir le code trop imbriqué en fusionnant deux `if` ou en sortant tôt d'une boucle (HR002).

### Nettoyer un projet

`clean` classe ce que le projet n'utilise plus selon son niveau de certitude : **sûr** (aucun fichier ne
l'importe, le nom de la fonction n'apparaît nulle part ailleurs — supprimé par `--apply`), **probable**
(son nom apparaît dans un réglage, ou il est public — seulement affiché), **à vérifier** (fichiers chargés
par un framework, fonctions décorées, copies, fichiers de données que rien ne cite — les données ne sont
jamais supprimées). `--apply` refuse de démarrer si le dépôt a des modifications non enregistrées, et
enregistre tout en un seul commit (`git revert` l'annule).

### Avec les agents IA

L'agent écrit, HumanReadable trouve ce qui est difficile à lire et corrige ce qui est sûr, l'agent
réécrit le reste et vérifie à nouveau. Installation pour Claude Code, Codex, Gemini CLI et Copilot :
[docs/ai-agents.md](docs/ai-agents.md).

### Dans les pull requests GitHub

`scan --format sarif` est lu par GitHub : les problèmes apparaissent sur les lignes modifiées des pull
requests. Un workflow prêt à l'emploi : [docs/github-workflow.yml](docs/github-workflow.yml).

## Réglages du projet

Un fichier `.humanreadable.json` à la racine du projet est partagé par toute l'équipe (VS Code propose
les réglages pendant la saisie) :

```json
{
  "maxFunctionLines": 50,
  "rules": { "HR004": "off" },
  "allowedNames": ["df"],
  "ignore": ["legacy/", "*.min.js"],
  "style": { "naming": { "javascript": "camelCase" }, "naturalLanguage": "french" }
}
```

Les options de la ligne de commande passent avant ce fichier ; ce fichier passe avant les réglages
personnels de VS Code.

## Développement

Prérequis : Node.js 20 ou plus récent.

```bash
npm install
npm run build
npm test
node packages/cli/dist/index.js scan packages   # HumanReadable vérifie son propre code : 0 problème
npm run package                                 # fabrique le .vsix dans packages/vscode
```

Ouvrir le dossier dans VS Code et appuyer sur **F5** pour essayer l'extension sur le dossier `examples`.

## Licence

MIT
