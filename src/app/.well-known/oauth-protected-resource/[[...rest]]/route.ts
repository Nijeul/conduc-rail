// Métadonnées de la ressource protégée (RFC 9728) : indique à claude.ai que
// /api/mcp est protégé par notre serveur d'autorisation OAuth.

import {
  metadonneesRessourceProtegee,
  origine,
  reponseJson,
  reponseOptions,
} from '@/lib/mcp/oauth'

export function GET(req: Request) {
  return reponseJson(metadonneesRessourceProtegee(origine(req)))
}

export function OPTIONS() {
  return reponseOptions()
}
