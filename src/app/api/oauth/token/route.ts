// Endpoint token OAuth 2.1 : échange code + PKCE → jeton d'accès « croat_… »
// (stocké haché, 7 jours) + refresh token « crref_… ». Clients publics
// uniquement (token_endpoint_auth_method: none).

import { prisma } from '@/lib/prisma'
import {
  DUREE_ACCESS_TOKEN_S,
  SCOPE,
  aleatoire,
  erreurOAuth,
  hacher,
  reponseJson,
  reponseOptions,
  verifierPkce,
} from '@/lib/mcp/oauth'

async function lireParametres(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get('content-type') ?? ''
  if (type.includes('application/json')) {
    return (await req.json()) as Record<string, string>
  }
  const texte = await req.text()
  return Object.fromEntries(new URLSearchParams(texte))
}

export async function POST(req: Request) {
  let params: Record<string, string>
  try {
    params = await lireParametres(req)
  } catch {
    return erreurOAuth('invalid_request', 'Corps de requête illisible')
  }

  if (params.grant_type === 'authorization_code') {
    const { code, code_verifier, redirect_uri, client_id } = params
    if (!code || !code_verifier || !client_id) {
      return erreurOAuth('invalid_request', 'code, code_verifier et client_id requis')
    }
    const enregistrement = await prisma.oAuthCode.findUnique({
      where: { codeHash: hacher(code) },
    })
    if (!enregistrement) return erreurOAuth('invalid_grant', 'Code inconnu ou déjà utilisé')
    // Code à usage unique : supprimé quoi qu'il arrive
    await prisma.oAuthCode.delete({ where: { id: enregistrement.id } })

    if (enregistrement.expiresAt.getTime() < Date.now())
      return erreurOAuth('invalid_grant', 'Code expiré')
    if (enregistrement.clientId !== client_id)
      return erreurOAuth('invalid_grant', 'client_id ne correspond pas')
    if (redirect_uri && enregistrement.redirectUri !== redirect_uri)
      return erreurOAuth('invalid_grant', 'redirect_uri ne correspond pas')
    if (!verifierPkce(code_verifier, enregistrement.codeChallenge))
      return erreurOAuth('invalid_grant', 'Vérification PKCE échouée')

    const accessToken = aleatoire('croat_')
    const refreshToken = aleatoire('crref_')
    await prisma.oAuthToken.create({
      data: {
        tokenHash: hacher(accessToken),
        refreshHash: hacher(refreshToken),
        clientId: enregistrement.clientId,
        userId: enregistrement.userId,
        scope: enregistrement.scope ?? SCOPE,
        expiresAt: new Date(Date.now() + DUREE_ACCESS_TOKEN_S * 1000),
      },
    })
    return reponseJson({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: DUREE_ACCESS_TOKEN_S,
      refresh_token: refreshToken,
      scope: enregistrement.scope ?? SCOPE,
    })
  }

  if (params.grant_type === 'refresh_token') {
    const { refresh_token } = params
    if (!refresh_token) return erreurOAuth('invalid_request', 'refresh_token requis')
    const enregistrement = await prisma.oAuthToken.findUnique({
      where: { refreshHash: hacher(refresh_token) },
    })
    if (!enregistrement) return erreurOAuth('invalid_grant', 'refresh_token inconnu')

    const accessToken = aleatoire('croat_')
    await prisma.oAuthToken.update({
      where: { id: enregistrement.id },
      data: {
        tokenHash: hacher(accessToken),
        expiresAt: new Date(Date.now() + DUREE_ACCESS_TOKEN_S * 1000),
      },
    })
    return reponseJson({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: DUREE_ACCESS_TOKEN_S,
      refresh_token,
      scope: enregistrement.scope ?? SCOPE,
    })
  }

  return erreurOAuth('unsupported_grant_type', `grant_type non géré : ${params.grant_type}`)
}

export function OPTIONS() {
  return reponseOptions()
}
