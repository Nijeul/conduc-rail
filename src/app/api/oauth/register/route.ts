// Enregistrement dynamique des clients OAuth (RFC 7591) — claude.ai
// s'enregistre lui-même à l'ajout du connecteur. Client public (PKCE, pas de
// secret) ; seules les redirect_uris https (ou localhost) sont acceptées.

import { prisma } from '@/lib/prisma'
import {
  erreurOAuth,
  redirectUriValide,
  reponseJson,
  reponseOptions,
} from '@/lib/mcp/oauth'

export async function POST(req: Request) {
  let corps: { redirect_uris?: unknown; client_name?: unknown }
  try {
    corps = await req.json()
  } catch {
    return erreurOAuth('invalid_client_metadata', 'Corps JSON invalide')
  }

  const uris = Array.isArray(corps.redirect_uris) ? corps.redirect_uris : []
  if (uris.length === 0 || !uris.every((u) => typeof u === 'string' && redirectUriValide(u))) {
    return erreurOAuth(
      'invalid_redirect_uri',
      'redirect_uris requis : URLs https (ou localhost) uniquement'
    )
  }

  const client = await prisma.oAuthClient.create({
    data: {
      nom: typeof corps.client_name === 'string' ? corps.client_name.slice(0, 200) : null,
      redirectUris: uris,
    },
  })

  return reponseJson(
    {
      client_id: client.id,
      client_name: client.nom ?? undefined,
      redirect_uris: uris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
    },
    201
  )
}

export function OPTIONS() {
  return reponseOptions()
}
