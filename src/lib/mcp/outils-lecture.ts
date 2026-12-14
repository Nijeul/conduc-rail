// Outils MCP de LECTURE — un outil par module de Conduc Rail.
// Toutes les réponses sont du JSON ; les montants sont en euros HT.

import { z } from 'zod/v4'
import { prisma } from '@/lib/prisma'
import { creerEnregistreur, verifierMembre } from './commun'

const PROJET = z.object({
  projetId: z.string().describe('Identifiant du chantier (voir lister_chantiers)'),
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function enregistrerOutilsLecture(server: any) {
  const outil = creerEnregistreur(server)

  outil<{ [k: string]: never }>(
    'lister_chantiers',
    'Liste les chantiers (projets) accessibles à l’utilisateur, avec leurs identifiants à utiliser dans les autres outils.',
    z.object({}),
    null,
    async (_args, user) => {
      const membres = await prisma.projetMember.findMany({
        where: { userId: user.id },
        include: { projet: true },
        orderBy: { projet: { updatedAt: 'desc' } },
      })
      return membres.map((m) => ({
        projetId: m.projetId,
        nom: m.projet.name,
        role: m.role,
        numeroAffaire: m.projet.numeroAffaire,
        numeroCommande: m.projet.numeroCommande,
        dateDebut: m.projet.dateDebut,
        dateFin: m.projet.dateFin,
      }))
    }
  )

  outil<{ projetId: string }>(
    'lire_chantier',
    'Fiche complète d’un chantier : infos contractuelles, description, MOA, membres, et volumes par module.',
    PROJET,
    'infos',
    async ({ projetId }, user) => {
      const projet = await verifierMembre(user.id, projetId)
      const [membres, compteurs] = await Promise.all([
        prisma.projetMember.findMany({
          where: { projetId },
          include: { user: { select: { name: true, email: true, role: true } } },
        }),
        Promise.all([
          prisma.ligneDE.count({ where: { projetId } }),
          prisma.situation.count({ where: { projetId } }),
          prisma.prixNouveau.count({ where: { projetId } }),
          prisma.sousTraitant.count({ where: { projetId } }),
          prisma.evenementChantier.count({ where: { projetId } }),
          prisma.soudureAluminothermique.count({ where: { projetId } }),
          prisma.ligneARFManuelle.count({ where: { projetId } }),
          prisma.rapportJournalier.count({ where: { projetId } }),
          prisma.courrierChantier.count({ where: { projetId } }),
        ]),
      ])
      return {
        ...projet,
        membres: membres.map((m) => ({ ...m.user, roleProjet: m.role })),
        volumes: {
          lignesDE: compteurs[0],
          situations: compteurs[1],
          prixNouveaux: compteurs[2],
          sousTraitants: compteurs[3],
          evenementsJournal: compteurs[4],
          soudures: compteurs[5],
          lignesARF: compteurs[6],
          rapports: compteurs[7],
          courriers: compteurs[8],
        },
      }
    }
  )

  outil<{ projetId: string }>(
    'lire_detail_estimatif',
    'Détail Estimatif (DE) du chantier : chapitres et lignes (code, désignation, unité, quantité marché, PU HT, montant), avec le total HT.',
    PROJET,
    'detail-estimatif',
    async ({ projetId }, user) => {
      await verifierMembre(user.id, projetId)
      const lignes = await prisma.ligneDE.findMany({
        where: { projetId },
        orderBy: { ordre: 'asc' },
      })
      const totalHT = lignes.reduce(
        (s, l) => s + (l.estChapitre ? 0 : l.quantite * l.prixUnitaire),
        0
      )
      return {
        totalHT,
        lignes: lignes.map((l) => ({
          id: l.id,
          code: l.code,
          designation: l.designation,
          unite: l.unite,
          quantite: l.quantite,
          prixUnitaire: l.prixUnitaire,
          montant: l.estChapitre ? null : l.quantite * l.prixUnitaire,
          estChapitre: l.estChapitre,
          ordre: l.ordre,
        })),
      }
    }
  )

  outil<{ projetId: string; numero?: number }>(
    'lire_situations',
    'Situations de travaux du chantier. Sans `numero` : liste avec montants. Avec `numero` : détail des lignes (quantités cumulées, PU snapshotés, % d’avancement vs marché).',
    PROJET.extend({ numero: z.number().int().optional() }),
    'situations',
    async ({ projetId, numero }, user) => {
      await verifierMembre(user.id, projetId)
      if (numero === undefined) {
        const situations = await prisma.situation.findMany({
          where: { projetId },
          include: { lignes: true },
          orderBy: { numero: 'asc' },
        })
        return situations.map((s) => ({
          numero: s.numero,
          libelle: s.libelle,
          annee: s.annee,
          mois: s.mois,
          statut: s.statut,
          montantHT: s.lignes.reduce((t, l) => t + l.quantite * l.prixUnitaire, 0),
          commentaire: s.commentaire,
        }))
      }
      const situation = await prisma.situation.findUnique({
        where: { projetId_numero: { projetId, numero } },
        include: { lignes: { include: { ligneDE: true } } },
      })
      if (!situation) throw new Error(`Situation n°${numero} introuvable`)
      return {
        numero: situation.numero,
        libelle: situation.libelle,
        annee: situation.annee,
        mois: situation.mois,
        statut: situation.statut,
        commentaire: situation.commentaire,
        montantHT: situation.lignes.reduce((t, l) => t + l.quantite * l.prixUnitaire, 0),
        lignes: situation.lignes.map((l) => ({
          code: l.ligneDE.code,
          designation: l.ligneDE.designation,
          unite: l.ligneDE.unite,
          quantiteCumulee: l.quantite,
          quantiteMarche: l.ligneDE.quantite,
          prixUnitaire: l.prixUnitaire,
          montant: l.quantite * l.prixUnitaire,
          avancementPct:
            l.ligneDE.quantite > 0 ? Math.round((l.quantite / l.ligneDE.quantite) * 1000) / 10 : null,
        })),
      }
    }
  )

  outil<{ projetId: string }>(
    'lire_prix_nouveaux',
    'Prix nouveaux (travaux supplémentaires) : devis, montants présentés/acceptés, OS, statuts, totaux.',
    PROJET,
    'prix-nouveaux',
    async ({ projetId }, user) => {
      await verifierMembre(user.id, projetId)
      const pns = await prisma.prixNouveau.findMany({
        where: { projetId },
        orderBy: { ordre: 'asc' },
      })
      return {
        totaux: {
          presente: pns.reduce((s, p) => s + p.montantPresente, 0),
          accepte: pns.reduce((s, p) => s + (p.montantAccepte ?? 0), 0),
          pondere: pns.reduce(
            (s, p) => s + (p.montantPresente * p.potentielAcceptation) / 100,
            0
          ),
        },
        prixNouveaux: pns,
      }
    }
  )

  outil<{ projetId: string }>(
    'lire_sous_traitants',
    'Sous-traitants : fiches contractuelles, avenants, facturations mensuelles, cumuls et restes à facturer.',
    PROJET,
    'sous-traitants',
    async ({ projetId }, user) => {
      await verifierMembre(user.id, projetId)
      const sts = await prisma.sousTraitant.findMany({
        where: { projetId },
        include: { avenants: { orderBy: { numero: 'asc' } }, facturations: { orderBy: [{ annee: 'asc' }, { mois: 'asc' }] } },
        orderBy: { ordre: 'asc' },
      })
      return sts.map((st) => {
        const totalAvenants = st.avenants.reduce((s, a) => s + a.montant, 0)
        const totalFacture = st.facturations.reduce((s, f) => s + f.montant, 0)
        const montantTotal = st.montantMarche + totalAvenants
        return {
          id: st.id,
          nom: st.nom,
          contact: st.contact,
          telephone: st.telephone,
          email: st.email,
          paiementDirect: st.paiementDirect,
          montantMarche: st.montantMarche,
          avenants: st.avenants,
          montantTotal,
          facturations: st.facturations,
          totalFacture,
          resteAFacturer: montantTotal - totalFacture,
          commentaire: st.commentaire,
        }
      })
    }
  )

  outil<{ projetId: string; depuis?: string; jusqua?: string }>(
    'lire_journal',
    'Journal du chantier : événements datés (titre, description, catégorie, pièces jointes), filtrables par période (AAAA-MM-JJ).',
    PROJET.extend({
      depuis: z.string().optional().describe('Date de début AAAA-MM-JJ'),
      jusqua: z.string().optional().describe('Date de fin AAAA-MM-JJ'),
    }),
    'journal',
    async ({ projetId, depuis, jusqua }, user) => {
      await verifierMembre(user.id, projetId)
      const evenements = await prisma.evenementChantier.findMany({
        where: {
          projetId,
          ...(depuis || jusqua
            ? {
                date: {
                  ...(depuis ? { gte: new Date(`${depuis}T00:00:00Z`) } : {}),
                  ...(jusqua ? { lte: new Date(`${jusqua}T23:59:59Z`) } : {}),
                },
              }
            : {}),
        },
        include: { fichiers: { select: { nom: true, type: true, taille: true } }, categorieRef: true },
        orderBy: { date: 'asc' },
      })
      const categories = await prisma.categorieEvenement.findMany({
        where: { projetId },
        select: { nom: true },
      })
      return {
        categoriesDisponibles: categories.map((c) => c.nom),
        evenements: evenements.map((e) => ({
          id: e.id,
          date: e.date,
          titre: e.titre,
          description: e.description,
          categorie: e.categorieRef?.nom ?? e.categorie,
          afficherFrise: e.afficherFrise,
          piecesJointes: e.fichiers,
        })),
      }
    }
  )

  outil<{ projetId: string }>(
    'lire_fiche_ecart',
    'Fiche écart du chantier : chapitres et lignes (étude/écart, prévu au DCE, phase transitoire, EXE, impacts, délais, coûts).',
    PROJET,
    'journal',
    async ({ projetId }, user) => {
      await verifierMembre(user.id, projetId)
      return prisma.ligneFicheEcart.findMany({
        where: { projetId },
        orderBy: { ordre: 'asc' },
      })
    }
  )

  outil<{ projetId: string }>(
    'lire_soudures',
    'Suivi des soudures aluminothermiques (SA) : zone/BS, date, poinçon, PK, voie, file, épaisseurs, réception…',
    PROJET,
    'sa',
    async ({ projetId }, user) => {
      await verifierMembre(user.id, projetId)
      return prisma.soudureAluminothermique.findMany({
        where: { projetId },
        orderBy: { ordre: 'asc' },
      })
    }
  )

  outil<{ projetId: string }>(
    'lire_arf',
    'Suivi des ARF (fermetures de voie) et caténaires : lignes par date/voie avec heures prévues ITC, accordées, réelles et restituées.',
    PROJET,
    'suivi-arf',
    async ({ projetId }, user) => {
      await verifierMembre(user.id, projetId)
      return prisma.ligneARFManuelle.findMany({
        where: { projetId },
        orderBy: [{ date: 'asc' }, { ordre: 'asc' }],
      })
    }
  )

  outil<{ projetId: string; date?: string }>(
    'lire_rapports',
    'Rapports journaliers. Sans `date` : liste (date, titre, validé). Avec `date` (AAAA-MM-JJ) : rapport(s) complet(s) du jour, travaux pointés compris.',
    PROJET.extend({ date: z.string().optional() }),
    'rapports',
    async ({ projetId, date }, user) => {
      await verifierMembre(user.id, projetId)
      if (!date) {
        const rapports = await prisma.rapportJournalier.findMany({
          where: { projetId },
          select: { id: true, date: true, titre: true, valide: true },
          orderBy: { date: 'asc' },
        })
        return rapports
      }
      return prisma.rapportJournalier.findMany({
        where: {
          projetId,
          date: { gte: new Date(`${date}T00:00:00Z`), lte: new Date(`${date}T23:59:59Z`) },
        },
        include: { redacteur: { select: { name: true } } },
      })
    }
  )

  outil<{ projetId: string; courrierId?: string }>(
    'lire_courriers',
    'Courriers du chantier. Sans `courrierId` : liste (référence, objet, statut, destinataire). Avec : courrier complet, corps inclus.',
    PROJET.extend({ courrierId: z.string().optional() }),
    'courriers',
    async ({ projetId, courrierId }, user) => {
      await verifierMembre(user.id, projetId)
      if (courrierId) {
        const c = await prisma.courrierChantier.findFirst({
          where: { id: courrierId, projetId },
        })
        if (!c) throw new Error('Courrier introuvable')
        return c
      }
      return prisma.courrierChantier.findMany({
        where: { projetId },
        select: {
          id: true,
          reference: true,
          objet: true,
          type: true,
          statut: true,
          dateEnvoi: true,
          destinataire: true,
        },
        orderBy: { createdAt: 'asc' },
      })
    }
  )

  outil<{ projetId: string }>(
    'lire_compositions',
    'Compositions de trains travaux (TTx) : véhicules, nombres, caractéristiques et contrôles freinage/traction.',
    PROJET,
    'composition',
    async ({ projetId }, user) => {
      await verifierMembre(user.id, projetId)
      return prisma.compositionTTx.findMany({
        where: { projetId },
        orderBy: { date: 'desc' },
      })
    }
  )

  outil<{ projetId: string }>(
    'lire_tableaux_service',
    'Tableaux de service du chantier (grilles hebdomadaires) : liste avec semaine, année et contenu brut.',
    PROJET,
    'tableau-service',
    async ({ projetId }, user) => {
      await verifierMembre(user.id, projetId)
      return prisma.tableauService.findMany({
        where: { projetId },
        orderBy: [{ annee: 'desc' }, { semaine: 'desc' }],
      })
    }
  )
}
