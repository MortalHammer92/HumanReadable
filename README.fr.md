<p align="center"><img src="assets/logo.png" alt="HumanReadable logo: a friendly face made of code" width="128"></p>

<h1 align="center">HumanReadable : le linter de lisibilité pour le code écrit par IA</h1>

<p align="center"><strong>Trouvez le code généré par IA qui est difficile à lire, corrigez en un clic ce qui est sans risque, et laissez votre IA corriger le reste.</strong><br>
Extension VS Code, ligne de commande et serveur MCP. Gratuit, open source, hors ligne.</p>

<p align="center">
<a href="https://github.com/MortalHammer92/HumanReadable/actions/workflows/tests.yml"><img src="https://github.com/MortalHammer92/HumanReadable/actions/workflows/tests.yml/badge.svg" alt="Tests on Windows, macOS and Linux"></a>
<img src="https://img.shields.io/badge/VS%20Code-1.106%2B-10192C" alt="VS Code 1.106 or later">
<img src="https://img.shields.io/badge/languages-14-5eebc1" alt="14 programming languages">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-ffc46b" alt="MIT license"></a>
</p>

<p align="center"><a href="#installer">Installer</a> · <a href="#avec-claude-code-codex-copilot-et-gemini">Avec votre IA</a> · <a href="#ce-quil-vérifie">Ce qu'il vérifie</a> · <a href="#questions-fréquentes">Questions fréquentes</a> · <a href="README.md">Read in English</a></p>

![HumanReadable dans VS Code : un fichier Python écrit par une IA passe de 62 à 92 sur 100 en un clic, puis à 100 quand les nombres ont un nom. Ensuite, le guide d'un projet dit par où commencer la lecture](assets/demo.gif)

**HumanReadable** vérifie que le code reste **lisible et cohérent pour un humain**, surtout celui qu'écrivent les
assistants comme Claude Code, Codex, GitHub Copilot et Gemini. Il donne à chaque fichier une **note de lisibilité sur
100**, explique chaque problème avec des mots simples, et corrige ceux qui peuvent l'être sans changer ce que fait le programme.

## Pourquoi

Les IA écrivent vite du code qui marche. Elles laissent aussi des fonctions de 200 lignes, cinq niveaux de `if`
imbriqués, des variables nommées `data` ou `result2`, des nombres que personne n'explique et la même fonction écrite
trois fois. Les tests restent verts, et quelques semaines plus tard plus personne n'ose toucher au fichier.

HumanReadable repère cette **dette technique tant qu'elle est fraîche**, avant la relecture.

## Fonctionnalités

- **Une note de lisibilité** par fichier et pour tout le projet, avec une carte qui montre où sont les problèmes.
- **Des corrections automatiques sûres.** Le programme est comparé avant et après ; au moindre doute, la correction est refusée.
- **Un objectif court, pas un mur d'alertes :** les 10 corrections qui aident le plus, et les noms qui reviennent partout, réglés en une décision.
- **Ne juger que le nouveau code :** prenez une photo d'un vieux projet aujourd'hui, et ne voyez que ce qui s'ajoute ensuite.
- **Un guide de lecture du projet :** où il commence, sur quels fichiers repose le reste, à quoi sert chaque dossier.
- **Votre IA fait le reste.** Claude Code, Codex, Copilot et Gemini lisent le diagnostic et vérifient leurs changements.
- **De petits lots qui marchent toujours :** 10 corrections à la fois, vos tests avant et après, puis une comparaison du code à faire relire par une personne ou une autre IA.
- **Nettoyage du code mort** (Python, JavaScript, TypeScript) : vous cochez quoi supprimer, et tout part dans un seul commit git, annulable.
- **En cinq langues :** français, anglais, espagnol, allemand et italien. Le panneau, les alertes et les messages.
- **Aucune IA dans les vérifications.** Des règles simples, toujours le même résultat, et votre code reste chez vous.
- **Prévu pour les gros projets :** l'analyse tourne en arrière-plan et ne relit que les fichiers modifiés.

## Pour qui ?

- **Les développeurs qui codent avec une IA** et veulent comprendre, six mois plus tard, ce qu'elle a écrit.
- **Les équipes** qui relisent des pull requests pleines de code généré.
- **Les débutants** qui veulent apprendre ce qui rend un code clair : chaque problème est expliqué.

## Installer

Dans VS Code, ouvrez la vue Extensions (`Ctrl+Maj+X`), cherchez **HumanReadable** et cliquez sur **Installer**. Ou depuis un terminal :

```bash
code --install-extension mortalHammer92.humanreadable-vscode
```

L'extension est aussi sur le [Marketplace de VS Code](https://marketplace.visualstudio.com/items?itemName=mortalHammer92.humanreadable-vscode). Il faut VS Code 1.106 ou plus récent, et
[Node.js](https://nodejs.org) 20 ou plus récent sur l'ordinateur pour les agents IA et la ligne de commande.

Cliquez ensuite sur l'icône HumanReadable en haut à droite de l'éditeur : le panneau s'ouvre à côté de votre IA.

## Avec Claude Code, Codex, Copilot et Gemini

1. Dans l'onglet *Projet* du panneau, cliquez sur **Connecter**. HumanReadable montre ce qu'il va ajouter et demande votre accord.
2. Dites à votre IA : **« Regarde ce que dit HumanReadable et fais ton diagnostic. »**
3. Elle répond sans modifier aucun fichier : ce qui compte, ce qu'il vaut mieux laisser, et par où commencer.
4. **Vous choisissez.** Elle corrige, vérifie son travail et vous raconte, quelques fichiers à la fois.

Les IA se contrôlent aussi toutes seules : après chaque modification, elles n'entendent parler que des problèmes *ajoutés
par cette modification*, une seule fois. Vos fichiers `AGENTS.md` et `CLAUDE.md` ne sont jamais modifiés, et **Déconnecter** retire tout. Détails, serveur MCP et installation à la main :
[HumanReadable pour les agents IA](docs/ai-agents.md) (en anglais).

## Corriger un gros projet sans le casser

Un vieux projet peut avoir des milliers de problèmes. Ne les corrigez pas tous : avancez lot par lot.

1. **Choisir.** L'onglet *Projet*, ou `humanreadable next`, donne les 10 corrections les plus utiles, avec des consignes pour une personne ou une IA.
2. **Corriger.** À la main ou avec votre IA. Les consignes lui demandent de lancer les tests avant et après, et d'annuler une correction qui en casse un.
3. **Relire.** Dans **Modifiés**, *Est-ce que ça fait toujours la même chose ?* (ou `humanreadable review`) compare le code avant et après : les textes, nombres,
   appels et conditions qui ont changé, les noms supprimés mais encore utilisés, et les fichiers à lire en premier. Donnez-le à une IA qui n'a pas
   écrit les changements.
4. **Accepter**, puis passer au lot suivant.

Dites à HumanReadable comment lancer vos tests, et il s'en sert aussi : avec `"testCommand": "npm test"` dans les réglages, **Corriger le projet** et le
nettoyage les lancent avant et après, et remettent tout en place si l'un d'eux casse.

## Ce qu'il vérifie

| Règle | Ce qu'elle signale |
|---|---|
| `HR001 long-function` | Fonctions de plus de 40 lignes de code (réglable ; ni commentaires, ni lignes vides, ni documentation). Les blocs de test `describe`/`it` sont ignorés |
| `HR002 deep-nesting` | Code imbriqué sur plus de 3 niveaux dans une fonction. Les chaînes `else if` ne comptent pas |
| `HR003 vague-name` | Noms qui ne disent rien : `data`, `result`, `tmp`, `result2`, `df`, `processData`. Les noms courts connus (`i`, `x`, `e`, `id`) passent |
| `HR004 magic-number` | Nombres écrits en dur dans la logique (`subtotal * 0.2`). Un nombre nommé sur place (`VAT_RATE = 0.2`), un tableau de valeurs, un masque de bits ou un code HTTP passe |
| `HR005 redundant-comment` | Commentaires qui répètent le code (`# increment i`). Ceux qui expliquent *pourquoi* restent |
| `HR006 unused-name` | Imports et variables locales que rien n'utilise (Python, JavaScript, TypeScript, Java) |
| `HR007 long-file` | Fichiers de plus de 500 lignes de code. Les tests et les tables de valeurs sont laissés tranquilles |
| `HR008 complex-condition` | Conditions de plus de 4 parties qui mélangent « et » et « ou », ou de plus de 7 parties |
| `HR009 many-parameters` | Fonctions qui demandent plus de 6 valeurs dans le bon ordre. Valeurs par défaut et arguments nommés ne comptent pas |
| `HR010 commented-code` | Trois lignes de code ou plus transformées en commentaires |
| `HR011 silent-error` | Erreurs attrapées et ignorées sans un mot : `catch {}`, `except Exception: pass`. Un commentaire qui dit pourquoi suffit |
| `HR012 empty-test` | Tests qui ne vérifient rien, ou quelque chose de toujours vrai |
| `HR013 history-comment` | Commentaires qui racontent le dernier changement (« Changed from a list to a set ») au lieu d'expliquer le code |
| `HR014 placeholder-code` | Code provisoire qui remplace le vrai (« In a real application… », « Your logic here ») |
| `HR101 naming-style` | Un style de nom que le langage ou le projet n'utilise pas (`userName` en Python, `get_userName`) |
| `HR102 mixed-language` | Noms en français dans du code en anglais, ou l'inverse, et noms qui mélangent les deux (`get_prix`) |
| `HR103 duplicate-code` | Fonctions identiques à une autre fonction du projet, sous d'autres noms |
| `HR104 duplicate-markup` | Blocs HTML répétés dans plusieurs vues ERB, à mettre dans un partiel |

**Langages pris en charge :** Python, JavaScript, TypeScript, Ruby (et vues ERB), Java, C#, PHP, Go, C, C++, MQL5, Rust,
Kotlin et Swift.

| | Vérifications | Corrections automatiques | Code inutilisé |
|---|---|---|---|
| Python, JavaScript, TypeScript | toutes, HR006 compris | commentaires, noms, imbrications | fichiers et fonctions |
| Java | toutes, HR006 compris | commentaires, noms, imbrications | listé, jamais « sûr » |
| Ruby, C#, PHP, Go, C, C++, MQL5, Rust | toutes sauf HR006 | commentaires, noms, imbrications, quand on peut les prouver | listé, jamais « sûr » |
| Kotlin, Swift | toutes sauf HR006 | commentaires | listé, jamais « sûr » |
| Vues ERB | leur code Ruby, et HR104 | aucune | |

## Dans VS Code

- Les problèmes sont soulignés pendant la frappe, et l'ampoule propose chaque correction.
- Onglet **Fichier** : la note actuelle et celle après correction, le code avant et après, et **Annuler**.
- Onglet **Projet** : 10 corrections pour commencer, ce qui revient le plus, la carte des dossiers et la courbe de la note.
  **Modifiés** montre ce qui vient d'être écrit, **Nouveaux** ce qui s'est ajouté depuis la photo du projet.
- Onglet **Guide** : comment lire le projet, dans quel ordre, et à quoi sert chaque dossier.
- Onglet **Nettoyage** : fichiers et fonctions inutilisés, du plus sûr au plus incertain. Rien n'est coché au départ : vous choisissez.
- **Laisser Claude corriger** envoie à Claude Code ce que des règles ne savent pas corriger. **Copier pour une autre IA** le fait pour les autres.
- La langue se choisit en bas du panneau, ou avec `humanreadable.language`. Vos IA et la ligne de commande restent en anglais.
- `humanreadable.fixOnSave` applique les corrections sûres à chaque enregistrement (désactivé par défaut).

## Ligne de commande et intégration continue

L'outil en ligne de commande n'est pas encore sur npm. Fabriquez-le à partir des sources :

```bash
git clone https://github.com/MortalHammer92/HumanReadable.git
cd HumanReadable
npm install
npm run build
node packages/cli/dist/index.js scan chemin/du/projet
```

| Commande | Ce qu'elle fait |
|---|---|
| `scan` | Liste tous les problèmes, code de sortie 1 s'il y en a. `--format text`, `json`, `sarif` ou `agent` |
| `fix` | Applique les corrections sûres. `--dry-run --diff` les montre d'abord |
| `report` | Note sur 100, corrections pour commencer et ce qui revient le plus |
| `guide` | Comment lire un projet : points de départ, fichiers centraux, dossiers |
| `next` | Le prochain lot de corrections, sous forme de consignes (`--count 5` pour un lot plus petit) |
| `review` | Ce que les derniers changements ont pu casser. `--tests` lance aussi vos tests |
| `baseline` | Prend une photo du projet. Ensuite, `scan --new` ne montre que ce qui s'est ajouté |
| `clean` | Trouve le code et les données inutilisés. `--apply` supprime la partie sûre en un commit git |
| `init` | Apprend le style de noms et la langue du projet |
| `lsp` | Serveur de langage pour Neovim, Helix, Zed, Sublime Text et d'autres |
| `mcp` | Serveur MCP pour Claude Code, Codex, Gemini CLI et Copilot |

`scan --since main` et `report --since main` ne montrent que ce qu'une branche ajoute : un court résumé pour chaque **pull
request**. Avec `--format sarif`, les problèmes apparaissent dans les **pull requests GitHub** : voir le [workflow prêt à l'emploi](docs/github-workflow.yml).

## Réglages

Un fichier `.humanreadable.json` à la racine du projet est partagé par toute l'équipe, et VS Code le complète pendant la saisie :

```json
{
  "maxFunctionLines": 50,
  "maxFileLines": 600,
  "rules": { "HR004": "off" },
  "allowedNames": ["df"],
  "ignore": ["legacy/", "*.min.js"],
  "protected": ["vendor/", "audited.py"],
  "testCommand": "npm test",
  "style": { "naming": { "javascript": "camelCase" }, "naturalLanguage": "french" }
}
```

`ignore` écarte des fichiers. Les fichiers `protected` sont toujours vérifiés, mais aucune correction ne les modifie, et les IA
connectées ont pour consigne de ne pas y toucher.

## Questions fréquentes

**Mon projet a déjà des milliers de problèmes. Par où commencer ?**
Dans l'onglet *Projet*, choisissez **Nouveaux** et prenez une photo du projet : seul ce qui s'ajoute ensuite est montré. Quand
vous avez un moment, les 10 corrections de **Tous** sont celles qui aident le plus.

**La relecture prouve-t-elle que rien n'est cassé ?**
Non. Elle montre où regarder. Lors d'un essai sur du code Python, 108 petites erreurs ont été ajoutées une par une (condition inversée, nombre changé,
appel oublié…) et chacune a été signalée. Elle peut quand même rater deux lignes échangées ou deux variables inversées. Vos tests restent la meilleure preuve.

**Quelle différence avec ESLint, Ruff, RuboCop ou SonarQube ?**
Ces outils couvrent bien plus : bugs, sécurité, conventions de chaque langage. HumanReadable pose une seule question, avec les
mêmes règles dans 14 langages : est-ce qu'une personne peut lire ce code ? Il se marie bien avec eux.

**Est-ce qu'il détecte si un code a été écrit par une IA ?**
Non. Il ne devine pas qui a écrit le code, et ce n'est pas un outil pour le cacher. Il vérifie qu'on peut le lire.

**Une correction peut-elle casser mon programme ?**
Les corrections automatiques suppriment les commentaires qui répètent le code, renomment des variables locales et
aplatissent des conditions imbriquées, rien d'autre. Le programme est comparé avant et après, et au moindre doute rien
n'est changé. Elles ont été essayées sur les bibliothèques standard de Python et de Go, et sur des milliers de petits
programmes aléatoires. En C#, les mêmes contrôles s'appliquent, mais rien n'a pu être exécuté. Gardez vos tests : c'est la meilleure preuve.

**Mon code quitte-t-il mon ordinateur ?**
Pas avec HumanReadable : il marche hors ligne et ne collecte rien. Si vous demandez à une IA de corriger le code, elle
utilise son propre service, comme d'habitude.

**Peut-on désactiver une règle ou écarter un dossier ?**
Oui : `"rules": { "HR004": "off" }` et `"ignore": ["legacy/"]` dans les réglages, ou **Laisser ce dossier de côté** sur la carte.

## Développement

```bash
npm install
npm test                                        # compile, puis lance les tests
node packages/cli/dist/index.js scan packages   # HumanReadable vérifie son propre code : 0 problème
```

Ouvrez le dossier dans VS Code et appuyez sur **F5** pour essayer l'extension sur le dossier `examples`. `npm run package` fabrique
le fichier `.vsix` de l'extension, dans `packages/vscode`.

Les idées et les bugs sont les bienvenus dans les [issues](https://github.com/MortalHammer92/HumanReadable/issues). Une fausse alerte est un bug : signalez-la avec le
code qui l'a provoquée. Ce qui a changé à chaque version : [CHANGELOG.md](CHANGELOG.md) (en anglais).

## Licence

[MIT](LICENSE)
