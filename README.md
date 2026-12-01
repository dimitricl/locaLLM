# locallm

Application de bureau pour discuter avec des modèles de langage **locaux** sur Mac (Apple Silicon). Tauri 2 (Rust) + React 19 + TypeScript.

## Fonctionnalités

- **Plusieurs fournisseurs** : Ollama, MLX-LM et tout serveur compatible OpenAI (LM Studio, etc.), avec endpoints configurables.
- **Chat en streaming**, historique de conversations dans SQLite (recherche, épingles, tags, export Markdown/JSON).
- **Mode comparaison** : deux modèles répondent à la même question, puis un modèle juge produit une synthèse et des scores.
- **RAG local sur vos documents** : PDF, Word, PowerPoint, Excel, EPUB, HTML, RTF et fichiers texte. Chaque document est découpé en passages, indexé par embeddings (Ollama, `embeddinggemma-2:740m-mxfp8`) et seuls les passages pertinents sont envoyés au modèle. Sans Ollama, repli sur une recherche par mots-clés (BM25), signalé dans l'interface. Pas d'OCR : les images et PDF scannés ne sont pas lus.
- **Recherche web** optionnelle, métriques de génération (tokens/s), outils locaux désactivés par défaut.
- Les appels réseau passent par le backend Rust (CSP stricte côté interface).

## Prérequis

- macOS sur Apple Silicon.
- Un fournisseur local, par exemple [Ollama](https://ollama.com) sur `127.0.0.1:11434`.
- Pour le RAG sémantique : `ollama pull embeddinggemma-2:740m-mxfp8`.

## Installation

Téléchargez le `.dmg` dans les [Releases](../../releases). L'app n'est **pas signée** : au premier lancement, faites un clic droit sur l'app puis « Ouvrir ».

## Développement

```sh
npm install
npm run tauri dev      # app complète
npm run build          # vérification TypeScript + build front
npm run lint && npm test
cd src-tauri && cargo clippy && cargo test
cargo test -- --ignored   # tests réels du RAG, nécessitent Ollama + le modèle d'embedding
npm run tauri build    # génère le .app / .dmg
```

Le contexte du projet (état, architecture, décisions) est dans [`docs/ctx/`](docs/ctx).
