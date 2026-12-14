// OAuth 2.1 pour le connecteur MCP : permet d'ajouter Conduc Rail comme
// connecteur personnalisé dans claude.ai (navigateur, mobile, Projets Claude).
// Flux : découverte (.well-known) → enregistrement dynamique du client (DCR)
// → /oauth/authorize (connexion + consentement) → /api/oauth/token (PKCE S256).
// Les jetons d'accès émis ont le préfixe « croat_ » et sont stockés hachés.

import { createHash, randomBytes } from 'crypto'
import { prisma } from '@/lib/prisma'

export const DUREE_ACCESS_TOKEN_S = 7 * 24 * 3600 // 7 jours
export const DUREE_CODE_S = 10 * 60 // 10 minutes
export const SCOPE = 'conduc-rail'

export function hacher(s: string): string {
  return createHash('sha256').update(s).digest('hex')
}

export function aleatoire(prefixe: string): string {
  return prefixe + randomBytes(32).toString('hex')
}

/** Origine publique de la requête (Vercel : x-forwarded-host / proto) */
export function origine(req: Request): string {
  const url = new URL(req.url)
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? url.host
  const proto = req.headers.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

export const ENTETES_CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, mcp-protocol-version',
  'Access-Control-Max-Age': '86400',
}

export function reponseJson(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...ENTETES_CORS },
  })
}

export function reponseOptions(): Response {
  return new Response(null, { status: 204, headers: ENTETES_CORS })
}

export function erreurOAuth(code: string, description: string, status = 400): Response {
  return reponseJson({ error: code, error_description: description }, status)
}

/** Une redirect_uri est-elle acceptable à l'enregistrement ? */
export function redirectUriValide(uri: string): boolean {
  try {
    const u = new URL(uri)
    if (u.protocol === 'https:') return true
    // http uniquement pour le développement local
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
  } catch {
    return false
  }
}

/** Vérifie PKCE S256 : sha256(verifier) en base64url === challenge */
export function verifierPkce(codeVerifier: string, codeChallenge: string): boolean {
  const calcule = createHash('sha256').update(codeVerifier).digest('base64url')
  return calcule === codeChallenge
}

/** Résout un jeton d'accès OAuth (préfixe croat_) vers un userId, ou null */
export async function utilisateurPourJetonOAuth(bearer: string): Promise<string | null> {
  const token = await prisma.oAuthToken.findUnique({
    where: { tokenHash: hacher(bearer) },
    select: { userId: true, expiresAt: true },
  })
  if (!token) return null
  if (token.expiresAt.getTime() < Date.now()) return null
  return token.userId
}

/** Métadonnées du serveur d'autorisation (RFC 8414) */
export function metadonneesServeurAutorisation(base: string) {
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/api/oauth/token`,
    registration_endpoint: `${base}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [SCOPE],
  }
}

/** Métadonnées de la ressource protégée (RFC 9728) */
export function metadonneesRessourceProtegee(base: string) {
  return {
    resource: `${base}/api/mcp`,
    authorization_servers: [base],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'],
  }
}
