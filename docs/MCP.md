# Connecteur MCP de Conduc Rail

Conduc Rail expose un serveur MCP (Model Context Protocol) qui permet à Claude
de lire et d'écrire dans vos chantiers : infos, Détail Estimatif, situations,
prix nouveaux, sous-traitants, journal (+ fiche écart), soudures, ARF,
rapports journaliers, courriers, compositions TTx, tableaux de service (lecture).

## 1. Générer un jeton

Page **Profil** → section « Accès Claude (connecteur MCP) » → **Générer un jeton**.
Copiez-le immédiatement : il n'est affiché qu'une fois (seule son empreinte est
stockée). « Régénérer » invalide l'ancien, « Révoquer » coupe l'accès.

Chaque utilisateur a son propre jeton : Claude n'accède qu'aux chantiers dont
cet utilisateur est membre, avec les mêmes règles que le site (un profil chef
de chantier est limité à l'onglet Gestion de Chantier).

## 2. Brancher Claude

URL du serveur : `https://<votre-domaine>/api/mcp`
Authentification : en-tête `Authorization: Bearer crmcp_…`

### Claude Code (terminal ou app de bureau)

```bash
claude mcp add --transport http conduc-rail https://<votre-domaine>/api/mcp \
  --header "Authorization: Bearer crmcp_VOTRE_JETON"
```

### Fichier .mcp.json (projet)

```json
{
  "mcpServers": {
    "conduc-rail": {
      "type": "http",
      "url": "https://<votre-domaine>/api/mcp",
      "headers": { "Authorization": "Bearer crmcp_VOTRE_JETON" }
    }
  }
}
```

### claude.ai (navigateur, mobile, Projets Claude)

claude.ai → **Paramètres → Connecteurs → Ajouter un connecteur personnalisé** →
URL : `https://<votre-domaine>/api/mcp` (rien d'autre à remplir).
claude.ai découvre automatiquement l'OAuth du site : vous êtes redirigé vers
la page de connexion Conduc Rail, vous vous connectez avec votre compte de
l'application, puis vous cliquez « Autoriser ». Le connecteur est ensuite
disponible dans toutes vos conversations ET dans les Projets Claude.
Chaque utilisateur (Nicolas, Jérémy…) fait de même avec son propre compte :
il ne verra que ses chantiers.

Révocation : supprimer le connecteur côté claude.ai, ou révoquer les jetons
depuis la base (table OAuthToken). Le jeton d'accès expire au bout de 7 jours
et se renouvelle automatiquement (refresh token).

## 3. Exemples d'usage

- « Liste mes chantiers » → `lister_chantiers`
- « Ajoute au journal du TRAM OA3-OA4 : réunion concessionnaires ce matin »
- « Crée la situation de décembre de Pissevieille à 100 % des quantités marché »
- « Enregistre la facturation de novembre du sous-traitant X : 12 500 € »
- « Colle ce WhatsApp et remplis les soudures du RAV Angoulême »
- Tâche planifiée Claude : « chaque lundi 7 h, fais le point des situations à établir »

## 4. Outils disponibles

Lecture : `lister_chantiers`, `lire_chantier`, `lire_detail_estimatif`,
`lire_situations`, `lire_prix_nouveaux`, `lire_sous_traitants`, `lire_journal`,
`lire_fiche_ecart`, `lire_soudures`, `lire_arf`, `lire_rapports`,
`lire_courriers`, `lire_compositions`, `lire_tableaux_service`.

Écriture : `creer_chantier`, `modifier_chantier`, `ecrire_lignes_de`,
`creer_situation`, `modifier_situation`, `supprimer_situation`,
`ecrire_prix_nouveaux`, `ecrire_sous_traitants`, `enregistrer_facturations_st`,
`ecrire_evenements_journal`, `ecrire_fiche_ecart`, `ecrire_soudures`,
`ecrire_arf`, `ecrire_rapports`, `ecrire_courriers`, `ecrire_compositions`.

Non exposés pour l'instant : écriture des tableaux de service, matrice
décisionnelle, planning minuté (structures complexes — à la demande).
