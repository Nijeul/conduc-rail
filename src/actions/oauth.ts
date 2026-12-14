'use server'

// Consentement OAuth du connecteur MCP : l'utilisateur connecté autorise
// (ou refuse) un client enregistré (claude.ai) ; un code à usage unique est
// émis puis échangé contre un jeton sur /api/oauth/token.

import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { redirect } from 'next/navigation'
import { DUREE_CODE_S, SCOPE, aleatoire, hacher } from '@/lib/mcp/oauth'

function versUri(base: string, params: Record<string, string | undefined>) {
  const url = new URL(base)
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) url.searchParams.set(k, v)
  }
  return url.toString()
}

export async function accorderAccesOAuth(formData: FormData) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Non authentifié')

  const clientId = String(formData.get('client_id') ?? '')
  const redirectUri = String(formData.get('redirect_uri') ?? '')
  const state = formData.get('state') ? String(formData.get('state')) : undefined
  const codeChallenge = String(formData.get('code_challenge') ?? '')
  const decision = String(formData.get('decision') ?? '')

  const client = await prisma.oAuthClient.findUnique({ where: { id: clientId } })
  const urisAutorisees = (client?.redirectUris as string[] | undefined) ?? []
  if (!client || !urisAutorisees.includes(redirectUri)) {
    throw new Error('Client OAuth ou redirect_uri invalide')
  }

  if (decision !== 'autoriser') {
    redirect(versUri(redirectUri, { error: 'access_denied', state }))
  }

  if (!codeChallenge) throw new Error('code_challenge requis (PKCE S256)')

  const code = aleatoire('ccode_')
  await prisma.oAuthCode.create({
    data: {
      codeHash: hacher(code),
      clientId,
      userId: session.user.id,
      redirectUri,
      codeChallenge,
      scope: SCOPE,
      expiresAt: new Date(Date.now() + DUREE_CODE_S * 1000),
    },
  })

  redirect(versUri(redirectUri, { code, state }))
}
