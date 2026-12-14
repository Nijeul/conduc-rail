// Socle du serveur MCP Conduc Rail : authentification par jeton personnel,
// contrôle d'accès (membre du projet + profil), format des réponses.
// Les outils MCP appliquent EXACTEMENT les mêmes règles que les Server
// Actions : jeton → utilisateur, puis vérification ProjetMember.

import { createHash } from 'crypto'
import { prisma } from '@/lib/prisma'
import { ONGLETS_PROJET, ROLE_CHEF_CHANTIER } from '@/lib/modules-projet'

export interface UtilisateurMcp {
  id: string
  name: string
  email: string
  role: string
}

export function hacherJeton(jeton: string): string {
  return createHash('sha256').update(jeton).digest('hex')
}

/**
 * Vérifie le jeton Bearer et renvoie l'AuthInfo attendu par mcp-handler.
 * Deux formats : « crmcp_… » (jeton personnel de la page Profil) et
 * « croat_… » (jeton OAuth émis pour claude.ai).
 */
export async function verifierJeton(_req: Request, bearerToken?: string) {
  if (!bearerToken) return undefined

  let userId: string | null = null
  if (bearerToken.startsWith('crmcp_')) {
    const user = await prisma.user.findUnique({
      where: { mcpTokenHash: hacherJeton(bearerToken) },
      select: { id: true },
    })
    userId = user?.id ?? null
  } else if (bearerToken.startsWith('croat_')) {
    const { utilisateurPourJetonOAuth } = await import('./oauth')
    userId = await utilisateurPourJetonOAuth(bearerToken)
  }

  if (!userId) return undefined
  return {
    token: bearerToken,
    clientId: userId,
    scopes: ['conduc-rail'],
    extra: { userId },
  }
}

/** Récupère l'utilisateur depuis le contexte d'appel d'un outil */
export async function utilisateurDepuisExtra(extra: unknown): Promise<UtilisateurMcp> {
  // Selon la version du SDK MCP, l'AuthInfo est exposé sous `extra.http.authInfo`
  // (SDK @modelcontextprotocol/server ≥ 2.x) ou directement sous `extra.authInfo`.
  type AuthInfo = { extra?: { userId?: string } }
  const ctx = extra as { authInfo?: AuthInfo; http?: { authInfo?: AuthInfo } } | undefined
  const authInfo = ctx?.http?.authInfo ?? ctx?.authInfo
  const userId = authInfo?.extra?.userId
  if (!userId) throw new Error('Non authentifié : jeton MCP absent ou invalide')
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, role: true },
  })
  if (!user) throw new Error('Utilisateur introuvable')
  return user
}

const MODULES_CHANTIER = new Set(
  ONGLETS_PROJET.find((o) => o.id === 'chantier')?.modules.map((m) => m.key) ?? []
)

/** Même règle que le site : le profil chef de chantier n'accède qu'à l'onglet Gestion de Chantier */
export function verifierModule(user: UtilisateurMcp, moduleKey: string | null) {
  if (!moduleKey) return
  if (user.role === ROLE_CHEF_CHANTIER && !MODULES_CHANTIER.has(moduleKey)) {
    throw new Error(
      `Accès refusé : le profil chef de chantier n'a pas accès au module « ${moduleKey} »`
    )
  }
}

/** Vérifie que l'utilisateur est membre du projet ; renvoie le projet */
export async function verifierMembre(userId: string, projetId: string) {
  const member = await prisma.projetMember.findUnique({
    where: { userId_projetId: { userId, projetId } },
    include: { projet: true },
  })
  if (!member) throw new Error('Accès refusé : vous n’êtes pas membre de ce projet')
  return member.projet
}

/** Réponse texte JSON d'un outil MCP */
export function reponse(data: unknown) {
  return {
    content: [
      { type: 'text' as const, text: JSON.stringify(data, null, 1) },
    ],
  }
}

export function reponseErreur(e: unknown) {
  const message = e instanceof Error ? e.message : String(e)
  return {
    content: [{ type: 'text' as const, text: `Erreur : ${message}` }],
    isError: true,
  }
}

/** "2026-11-19" → Date (UTC minuit) ; lève une erreur si invalide */
export function versDate(s: string): Date {
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00.000Z` : s)
  if (isNaN(d.getTime())) throw new Error(`Date invalide : « ${s} » (format attendu AAAA-MM-JJ)`)
  return d
}

type OutilHandler<A> = (args: A, user: UtilisateurMcp) => Promise<unknown>

/**
 * Enregistre un outil : authentification, contrôle de module, try/catch.
 * `moduleKey` = clé du module (modules-projet.ts) pour la règle chef de chantier,
 * ou null pour les outils transverses.
 */
export function creerEnregistreur(server: {
  registerTool: (
    nom: string,
    config: { description: string; inputSchema?: unknown },
    cb: (args: never, extra: unknown) => Promise<unknown>
  ) => void
}) {
  return function outil<A>(
    nom: string,
    description: string,
    inputSchema: unknown,
    moduleKey: string | null,
    fn: OutilHandler<A>
  ) {
    server.registerTool(
      nom,
      { description, inputSchema },
      async (args: never, extra: unknown) => {
        try {
          const user = await utilisateurDepuisExtra(extra)
          verifierModule(user, moduleKey)
          return reponse(await fn(args as A, user))
        } catch (e) {
          return reponseErreur(e)
        }
      }
    )
  }
}
