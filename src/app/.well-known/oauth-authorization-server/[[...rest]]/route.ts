// Métadonnées OAuth du serveur d'autorisation (RFC 8414) — découverte par
// claude.ai lors de l'ajout du connecteur MCP. La variante avec suffixe de
// chemin ([[...rest]]) répond aussi à /.well-known/oauth-authorization-server/api/mcp.

import {
  metadonneesServeurAutorisation,
  origine,
  reponseJson,
  reponseOptions,
} from '@/lib/mcp/oauth'

export function GET(req: Request) {
  return reponseJson(metadonneesServeurAutorisation(origine(req)))
}

export function OPTIONS() {
  return reponseOptions()
}
