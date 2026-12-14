// Serveur MCP de Conduc Rail — SEULE API Route autorisée de l'application
// (exception documentée dans CLAUDE.md) : c'est l'interface des agents IA
// (Claude), qui ne peuvent pas appeler les Server Actions.
// Authentification : jeton personnel « crmcp_… » (généré depuis /profil),
// envoyé en en-tête Authorization: Bearer.

import { createMcpHandler, withMcpAuth } from 'mcp-handler'
import { verifierJeton } from '@/lib/mcp/commun'
import { enregistrerOutilsLecture } from '@/lib/mcp/outils-lecture'
import { enregistrerOutilsEcriture } from '@/lib/mcp/outils-ecriture'

const handler = createMcpHandler((server) => {
  enregistrerOutilsLecture(server)
  enregistrerOutilsEcriture(server)
})

const handlerAvecAuth = withMcpAuth(handler, verifierJeton, { required: true })

export {
  handlerAvecAuth as GET,
  handlerAvecAuth as POST,
  handlerAvecAuth as DELETE,
}

export const maxDuration = 60
