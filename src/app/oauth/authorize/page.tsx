// Page d'autorisation OAuth du connecteur MCP : l'utilisateur (connecté à
// Conduc Rail) accorde ou refuse l'accès de claude.ai à ses chantiers.

import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { redirect } from 'next/navigation'
import { accorderAccesOAuth } from '@/actions/oauth'

interface PageProps {
  searchParams: Record<string, string | string[] | undefined>
}

function param(searchParams: PageProps['searchParams'], nom: string): string {
  const v = searchParams[nom]
  return typeof v === 'string' ? v : ''
}

function Erreur({ message }: { message: string }) {
  return (
    <div
      className="min-h-screen flex items-center justify-center"
      style={{ backgroundColor: '#004489' }}
    >
      <div className="bg-white rounded-lg shadow-lg p-8 max-w-md text-center">
        <h1 className="text-lg font-bold text-[#E20025] mb-2">Demande d&apos;autorisation invalide</h1>
        <p className="text-sm text-[#5A5A5A]">{message}</p>
      </div>
    </div>
  )
}

export default async function AutoriserPage({ searchParams }: PageProps) {
  const clientId = param(searchParams, 'client_id')
  const redirectUri = param(searchParams, 'redirect_uri')
  const state = param(searchParams, 'state')
  const codeChallenge = param(searchParams, 'code_challenge')
  const codeChallengeMethod = param(searchParams, 'code_challenge_method') || 'S256'
  const responseType = param(searchParams, 'response_type') || 'code'

  const session = await auth()
  if (!session?.user?.id) {
    const urlRetour = `/oauth/authorize?${new URLSearchParams(
      Object.entries(searchParams).flatMap(([k, v]) =>
        typeof v === 'string' ? [[k, v] as [string, string]] : []
      )
    ).toString()}`
    redirect(`/login?callbackUrl=${encodeURIComponent(urlRetour)}`)
  }

  if (responseType !== 'code') return <Erreur message="response_type doit être « code »." />
  if (!clientId || !redirectUri) return <Erreur message="client_id et redirect_uri sont requis." />
  if (!codeChallenge || codeChallengeMethod !== 'S256')
    return <Erreur message="PKCE S256 requis (code_challenge manquant ou méthode non gérée)." />

  const client = await prisma.oAuthClient.findUnique({ where: { id: clientId } })
  const urisAutorisees = (client?.redirectUris as string[] | undefined) ?? []
  if (!client) return <Erreur message="Client OAuth inconnu." />
  if (!urisAutorisees.includes(redirectUri))
    return <Erreur message="redirect_uri non enregistrée pour ce client." />

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center p-4"
      style={{ backgroundColor: '#004489' }}
    >
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-bold text-white">CONDUC RAIL</h1>
        <p className="text-sm mt-2" style={{ color: 'rgba(255,255,255,0.70)' }}>
          Autorisation d&apos;accès
        </p>
      </div>
      <div className="bg-white rounded-lg shadow-lg p-8 w-full max-w-md">
        <h2 className="text-lg font-bold text-[#004489] mb-1">
          {client.nom || 'Une application'} demande l&apos;accès
        </h2>
        <p className="text-sm text-[#5A5A5A] mb-4">
          Connecté en tant que <span className="font-medium">{session.user.email}</span>
        </p>
        <div className="bg-[#E5EFF8] border border-[#DCDCDC] rounded-lg p-4 text-sm text-[#003370] mb-6">
          <p className="font-medium mb-2">Cette application pourra, en votre nom :</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>consulter vos chantiers et tous leurs modules ;</li>
            <li>créer et modifier : journal, soudures, ARF, rapports, situations, DE, prix nouveaux, sous-traitants, courriers, compositions.</li>
          </ul>
          <p className="mt-2 text-xs text-[#5A5A5A]">
            Uniquement les chantiers dont vous êtes membre. Révocable à tout moment
            depuis votre page Profil (ou côté claude.ai en supprimant le connecteur).
          </p>
        </div>
        <form action={accorderAccesOAuth} className="flex gap-3">
          <input type="hidden" name="client_id" value={clientId} />
          <input type="hidden" name="redirect_uri" value={redirectUri} />
          <input type="hidden" name="state" value={state} />
          <input type="hidden" name="code_challenge" value={codeChallenge} />
          <button
            type="submit"
            name="decision"
            value="refuser"
            className="flex-1 px-4 py-2.5 rounded-md text-sm font-medium bg-white text-[#004489] border border-[#004489] hover:bg-[#E5EFF8]"
          >
            Refuser
          </button>
          <button
            type="submit"
            name="decision"
            value="autoriser"
            className="flex-1 px-4 py-2.5 rounded-md text-sm font-medium text-white bg-[#004489] hover:bg-[#003370]"
          >
            Autoriser
          </button>
        </form>
      </div>
    </div>
  )
}
