// Outils MCP d'ÉCRITURE — mêmes règles métier que les Server Actions :
// vérification de membre, validation zod, n° de situation séquentiel,
// PU snapshotés, unicité des facturations ST, ordre des lignes…

import { z } from 'zod/v4'
import { prisma } from '@/lib/prisma'
import { creerEnregistreur, verifierMembre, versDate } from './commun'

const PROJET = z.object({
  projetId: z.string().describe('Identifiant du chantier (voir lister_chantiers)'),
})

const ACTION = z.enum(['creer', 'modifier', 'supprimer'])

// Couleurs de la palette secondaire VINCI pour les catégories créées à la volée
const PALETTE_CATEGORIES = [
  { bg: '#E8EFDA', border: '#7AA536', text: '#5E8019', point: '#7AA536' },
  { bg: '#E5F1F9', border: '#307BFF', text: '#1E5BBF', point: '#307BFF' },
  { bg: '#FFF7D1', border: '#F2AB1B', text: '#B07900', point: '#F2AB1B' },
  { bg: '#FFE8E8', border: '#F25799', text: '#C23A77', point: '#F25799' },
  { bg: '#FCE8FF', border: '#A152E5', text: '#7B3BB3', point: '#A152E5' },
  { bg: '#F9E9D9', border: '#C26A32', text: '#9A4F1E', point: '#C26A32' },
  { bg: '#B2D4FC', border: '#80B4FF', text: '#2F6BC4', point: '#80B4FF' },
]

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function enregistrerOutilsEcriture(server: any) {
  const outil = creerEnregistreur(server)

  // ─── Chantiers ─────────────────────────────────────────────────────────────

  const ChampsChantier = {
    nom: z.string().min(1).optional(),
    description: z.string().optional(),
    moaNom: z.string().optional(),
    moaPrenom: z.string().optional(),
    moaAdresse: z.string().optional(),
    numeroAffaire: z.string().optional(),
    numeroCommande: z.string().optional(),
    numeroOTP: z.string().optional(),
    adresseChantier: z.string().optional(),
    dateDebut: z.string().optional().describe('AAAA-MM-JJ'),
    dateFin: z.string().optional().describe('AAAA-MM-JJ'),
  }

  type ChantierArgs = {
    nom?: string
    description?: string
    moaNom?: string
    moaPrenom?: string
    moaAdresse?: string
    numeroAffaire?: string
    numeroCommande?: string
    numeroOTP?: string
    adresseChantier?: string
    dateDebut?: string
    dateFin?: string
  }

  function donneesChantier(args: ChantierArgs) {
    const { nom, dateDebut, dateFin, ...reste } = args
    return {
      ...(nom !== undefined ? { name: nom } : {}),
      ...reste,
      ...(dateDebut !== undefined ? { dateDebut: versDate(dateDebut) } : {}),
      ...(dateFin !== undefined ? { dateFin: versDate(dateFin) } : {}),
    }
  }

  outil<ChantierArgs & { nom: string }>(
    'creer_chantier',
    'Crée un nouveau chantier dont l’utilisateur devient propriétaire. Renvoie le projetId à utiliser ensuite.',
    z.object({ ...ChampsChantier, nom: z.string().min(1) }),
    null,
    async (args, user) => {
      const projet = await prisma.projet.create({
        data: {
          ...donneesChantier(args),
          name: args.nom,
          members: { create: { userId: user.id, role: 'owner' } },
        },
      })
      return { projetId: projet.id, nom: projet.name }
    }
  )

  outil<ChantierArgs & { projetId: string }>(
    'modifier_chantier',
    'Modifie les informations d’un chantier (nom, description, MOA, numéros d’affaire/commande/OTP, adresse, dates).',
    PROJET.extend(ChampsChantier),
    'infos',
    async ({ projetId, ...args }, user) => {
      await verifierMembre(user.id, projetId)
      await prisma.projet.update({ where: { id: projetId }, data: donneesChantier(args) })
      return { ok: true }
    }
  )

  // ─── Détail Estimatif ──────────────────────────────────────────────────────

  outil<{
    projetId: string
    operations: {
      action: 'creer' | 'modifier' | 'supprimer'
      id?: string
      code?: string
      designation?: string
      unite?: string
      quantite?: number
      prixUnitaire?: number
      estChapitre?: boolean
      ordre?: number
    }[]
  }>(
    'ecrire_lignes_de',
    'Crée, modifie ou supprime des lignes du Détail Estimatif. `creer` : code, designation, unite, quantite, prixUnitaire (estChapitre pour un chapitre). `modifier`/`supprimer` : id (ou code unique).',
    PROJET.extend({
      operations: z.array(
        z.object({
          action: ACTION,
          id: z.string().optional(),
          code: z.string().optional(),
          designation: z.string().optional(),
          unite: z.string().optional(),
          quantite: z.number().optional(),
          prixUnitaire: z.number().optional(),
          estChapitre: z.boolean().optional(),
          ordre: z.number().int().optional(),
        })
      ),
    }),
    'detail-estimatif',
    async ({ projetId, operations }, user) => {
      await verifierMembre(user.id, projetId)
      const resultats: string[] = []
      for (const op of operations) {
        if (op.action === 'creer') {
          const maxOrdre = await prisma.ligneDE.aggregate({
            where: { projetId },
            _max: { ordre: true },
          })
          const ligne = await prisma.ligneDE.create({
            data: {
              projetId,
              code: op.code ?? '',
              designation: op.designation ?? '',
              unite: op.unite ?? '',
              quantite: op.quantite ?? 0,
              prixUnitaire: op.prixUnitaire ?? 0,
              estChapitre: op.estChapitre ?? false,
              ordre: op.ordre ?? (maxOrdre._max.ordre ?? -1) + 1,
            },
          })
          resultats.push(`créée ${ligne.code} (${ligne.id})`)
        } else {
          const ligne = op.id
            ? await prisma.ligneDE.findFirst({ where: { id: op.id, projetId } })
            : await prisma.ligneDE.findFirst({ where: { projetId, code: op.code } })
          if (!ligne) throw new Error(`Ligne DE introuvable (${op.id ?? op.code})`)
          if (op.action === 'supprimer') {
            await prisma.ligneDE.delete({ where: { id: ligne.id } })
            resultats.push(`supprimée ${ligne.code}`)
          } else {
            await prisma.ligneDE.update({
              where: { id: ligne.id },
              data: {
                ...(op.code !== undefined ? { code: op.code } : {}),
                ...(op.designation !== undefined ? { designation: op.designation } : {}),
                ...(op.unite !== undefined ? { unite: op.unite } : {}),
                ...(op.quantite !== undefined ? { quantite: op.quantite } : {}),
                ...(op.prixUnitaire !== undefined ? { prixUnitaire: op.prixUnitaire } : {}),
                ...(op.estChapitre !== undefined ? { estChapitre: op.estChapitre } : {}),
                ...(op.ordre !== undefined ? { ordre: op.ordre } : {}),
              },
            })
            resultats.push(`modifiée ${op.code ?? ligne.code}`)
          }
        }
      }
      return { resultats }
    }
  )

  // ─── Situations ────────────────────────────────────────────────────────────

  const LigneSituationInput = z.object({
    code: z.string().describe('Code de la ligne du DE (ex. PB02)'),
    quantite: z.number().describe('Quantité CUMULÉE réalisée'),
  })

  outil<{
    projetId: string
    annee: number
    mois: number
    libelle?: string
    commentaire?: string
    quantitesMarche?: boolean
    lignes?: { code: string; quantite: number }[]
  }>(
    'creer_situation',
    'Crée une situation de travaux (n° séquentiel automatique, PU snapshotés depuis le DE). `quantitesMarche: true` remplit toutes les lignes à 100 % des quantités du marché ; sinon fournir `lignes` (quantités cumulées par code DE).',
    PROJET.extend({
      annee: z.number().int(),
      mois: z.number().int().min(1).max(12),
      libelle: z.string().optional(),
      commentaire: z.string().optional(),
      quantitesMarche: z.boolean().optional(),
      lignes: z.array(LigneSituationInput).optional(),
    }),
    'situations',
    async ({ projetId, annee, mois, libelle, commentaire, quantitesMarche, lignes }, user) => {
      await verifierMembre(user.id, projetId)
      const lignesDE = await prisma.ligneDE.findMany({
        where: { projetId, estChapitre: false },
      })
      const parCode = new Map(lignesDE.map((l) => [l.code, l]))
      const aCreer: { ligneDEId: string; quantite: number; prixUnitaire: number }[] = []
      if (quantitesMarche) {
        for (const l of lignesDE)
          aCreer.push({ ligneDEId: l.id, quantite: l.quantite, prixUnitaire: l.prixUnitaire })
      } else {
        for (const l of lignes ?? []) {
          const de = parCode.get(l.code)
          if (!de) throw new Error(`Code DE inconnu : ${l.code}`)
          aCreer.push({ ligneDEId: de.id, quantite: l.quantite, prixUnitaire: de.prixUnitaire })
        }
      }
      const max = await prisma.situation.aggregate({
        where: { projetId },
        _max: { numero: true },
      })
      const situation = await prisma.situation.create({
        data: {
          projetId,
          numero: (max._max.numero ?? 0) + 1,
          annee,
          mois,
          libelle,
          commentaire,
          lignes: { create: aCreer },
        },
        include: { lignes: true },
      })
      return {
        numero: situation.numero,
        montantHT: situation.lignes.reduce((s, l) => s + l.quantite * l.prixUnitaire, 0),
      }
    }
  )

  outil<{
    projetId: string
    numero: number
    libelle?: string
    commentaire?: string
    statut?: 'brouillon' | 'validee'
    lignes?: { code: string; quantite: number }[]
  }>(
    'modifier_situation',
    'Modifie une situation existante : libellé, commentaire, statut (brouillon/validee) et/ou quantités cumulées par code DE (les PU snapshotés sont conservés).',
    PROJET.extend({
      numero: z.number().int(),
      libelle: z.string().optional(),
      commentaire: z.string().optional(),
      statut: z.enum(['brouillon', 'validee']).optional(),
      lignes: z.array(LigneSituationInput).optional(),
    }),
    'situations',
    async ({ projetId, numero, libelle, commentaire, statut, lignes }, user) => {
      await verifierMembre(user.id, projetId)
      const situation = await prisma.situation.findUnique({
        where: { projetId_numero: { projetId, numero } },
      })
      if (!situation) throw new Error(`Situation n°${numero} introuvable`)
      await prisma.situation.update({
        where: { id: situation.id },
        data: {
          ...(libelle !== undefined ? { libelle } : {}),
          ...(commentaire !== undefined ? { commentaire } : {}),
          ...(statut !== undefined ? { statut } : {}),
        },
      })
      for (const l of lignes ?? []) {
        const de = await prisma.ligneDE.findFirst({ where: { projetId, code: l.code } })
        if (!de) throw new Error(`Code DE inconnu : ${l.code}`)
        await prisma.ligneSituation.upsert({
          where: { situationId_ligneDEId: { situationId: situation.id, ligneDEId: de.id } },
          update: { quantite: l.quantite },
          create: {
            situationId: situation.id,
            ligneDEId: de.id,
            quantite: l.quantite,
            prixUnitaire: de.prixUnitaire,
          },
        })
      }
      return { ok: true }
    }
  )

  outil<{ projetId: string; numero: number }>(
    'supprimer_situation',
    'Supprime définitivement une situation et ses lignes.',
    PROJET.extend({ numero: z.number().int() }),
    'situations',
    async ({ projetId, numero }, user) => {
      await verifierMembre(user.id, projetId)
      const situation = await prisma.situation.findUnique({
        where: { projetId_numero: { projetId, numero } },
      })
      if (!situation) throw new Error(`Situation n°${numero} introuvable`)
      await prisma.situation.delete({ where: { id: situation.id } })
      return { ok: true }
    }
  )

  // ─── Prix nouveaux ─────────────────────────────────────────────────────────

  outil<{
    projetId: string
    operations: {
      action: 'creer' | 'modifier' | 'supprimer'
      id?: string
      numero?: string
      intitule?: string
      dateDevis?: string
      montantPresente?: number
      potentielAcceptation?: number
      montantAccepte?: number
      debourseReel?: number
      numeroOS?: string
      dateOS?: string
      delaiSupplementaire?: string
      statut?: 'a_venir' | 'en_cours' | 'accepte' | 'refuse'
      commentaire?: string
    }[]
  }>(
    'ecrire_prix_nouveaux',
    'Crée, modifie ou supprime des prix nouveaux. `modifier`/`supprimer` : id (ou numero de devis).',
    PROJET.extend({
      operations: z.array(
        z.object({
          action: ACTION,
          id: z.string().optional(),
          numero: z.string().optional(),
          intitule: z.string().optional(),
          dateDevis: z.string().optional().describe('AAAA-MM-JJ'),
          montantPresente: z.number().optional(),
          potentielAcceptation: z.number().int().min(0).max(100).optional(),
          montantAccepte: z.number().nullable().optional(),
          debourseReel: z.number().nullable().optional(),
          numeroOS: z.string().optional(),
          dateOS: z.string().optional().describe('AAAA-MM-JJ'),
          delaiSupplementaire: z.string().optional(),
          statut: z.enum(['a_venir', 'en_cours', 'accepte', 'refuse']).optional(),
          commentaire: z.string().optional(),
        })
      ),
    }),
    'prix-nouveaux',
    async ({ projetId, operations }, user) => {
      await verifierMembre(user.id, projetId)
      const resultats: string[] = []
      for (const op of operations) {
        const donnees = {
          ...(op.numero !== undefined ? { numero: op.numero } : {}),
          ...(op.intitule !== undefined ? { intitule: op.intitule } : {}),
          ...(op.dateDevis !== undefined ? { dateDevis: versDate(op.dateDevis) } : {}),
          ...(op.montantPresente !== undefined ? { montantPresente: op.montantPresente } : {}),
          ...(op.potentielAcceptation !== undefined
            ? { potentielAcceptation: op.potentielAcceptation }
            : {}),
          ...(op.montantAccepte !== undefined ? { montantAccepte: op.montantAccepte } : {}),
          ...(op.debourseReel !== undefined ? { debourseReel: op.debourseReel } : {}),
          ...(op.numeroOS !== undefined ? { numeroOS: op.numeroOS } : {}),
          ...(op.dateOS !== undefined ? { dateOS: versDate(op.dateOS) } : {}),
          ...(op.delaiSupplementaire !== undefined
            ? { delaiSupplementaire: op.delaiSupplementaire }
            : {}),
          ...(op.statut !== undefined ? { statut: op.statut } : {}),
          ...(op.commentaire !== undefined ? { commentaire: op.commentaire } : {}),
        }
        if (op.action === 'creer') {
          if (!op.intitule) throw new Error('intitule requis pour créer un prix nouveau')
          const max = await prisma.prixNouveau.aggregate({
            where: { projetId },
            _max: { ordre: true },
          })
          const pn = await prisma.prixNouveau.create({
            data: {
              projetId,
              intitule: op.intitule,
              ...donnees,
              ordre: (max._max.ordre ?? -1) + 1,
            },
          })
          resultats.push(`créé ${pn.numero ?? pn.intitule} (${pn.id})`)
        } else {
          const pn = op.id
            ? await prisma.prixNouveau.findFirst({ where: { id: op.id, projetId } })
            : await prisma.prixNouveau.findFirst({ where: { projetId, numero: op.numero } })
          if (!pn) throw new Error(`Prix nouveau introuvable (${op.id ?? op.numero})`)
          if (op.action === 'supprimer') {
            await prisma.prixNouveau.delete({ where: { id: pn.id } })
            resultats.push(`supprimé ${pn.numero ?? pn.intitule}`)
          } else {
            await prisma.prixNouveau.update({ where: { id: pn.id }, data: donnees })
            resultats.push(`modifié ${pn.numero ?? pn.intitule}`)
          }
        }
      }
      return { resultats }
    }
  )

  // ─── Sous-traitants ────────────────────────────────────────────────────────

  outil<{
    projetId: string
    operations: {
      action: 'creer' | 'modifier' | 'supprimer' | 'ajouter_avenant'
      id?: string
      nom?: string
      contact?: string
      telephone?: string
      email?: string
      paiementDirect?: boolean
      montantMarche?: number
      commentaire?: string
      avenant?: { libelle?: string; montant: number; date?: string }
    }[]
  }>(
    'ecrire_sous_traitants',
    'Crée/modifie/supprime des sous-traitants, ou leur ajoute un avenant (action `ajouter_avenant` + champ `avenant`). Cible par id ou par nom.',
    PROJET.extend({
      operations: z.array(
        z.object({
          action: z.enum(['creer', 'modifier', 'supprimer', 'ajouter_avenant']),
          id: z.string().optional(),
          nom: z.string().optional(),
          contact: z.string().optional(),
          telephone: z.string().optional(),
          email: z.string().optional(),
          paiementDirect: z.boolean().optional(),
          montantMarche: z.number().optional(),
          commentaire: z.string().optional(),
          avenant: z
            .object({
              libelle: z.string().optional(),
              montant: z.number(),
              date: z.string().optional().describe('AAAA-MM-JJ'),
            })
            .optional(),
        })
      ),
    }),
    'sous-traitants',
    async ({ projetId, operations }, user) => {
      await verifierMembre(user.id, projetId)
      const resultats: string[] = []
      for (const op of operations) {
        if (op.action === 'creer') {
          if (!op.nom) throw new Error('nom requis pour créer un sous-traitant')
          const max = await prisma.sousTraitant.aggregate({
            where: { projetId },
            _max: { ordre: true },
          })
          const st = await prisma.sousTraitant.create({
            data: {
              projetId,
              nom: op.nom,
              contact: op.contact,
              telephone: op.telephone,
              email: op.email,
              paiementDirect: op.paiementDirect ?? false,
              montantMarche: op.montantMarche ?? 0,
              commentaire: op.commentaire,
              ordre: (max._max.ordre ?? -1) + 1,
            },
          })
          resultats.push(`créé ${st.nom} (${st.id})`)
          continue
        }
        const st = op.id
          ? await prisma.sousTraitant.findFirst({ where: { id: op.id, projetId } })
          : await prisma.sousTraitant.findFirst({
              where: { projetId, nom: { equals: op.nom, mode: 'insensitive' } },
            })
        if (!st) throw new Error(`Sous-traitant introuvable (${op.id ?? op.nom})`)
        if (op.action === 'supprimer') {
          await prisma.sousTraitant.delete({ where: { id: st.id } })
          resultats.push(`supprimé ${st.nom}`)
        } else if (op.action === 'ajouter_avenant') {
          if (!op.avenant) throw new Error('champ avenant requis')
          const maxAv = await prisma.avenantSousTraitant.aggregate({
            where: { sousTraitantId: st.id },
            _max: { numero: true },
          })
          await prisma.avenantSousTraitant.create({
            data: {
              sousTraitantId: st.id,
              numero: (maxAv._max.numero ?? 0) + 1,
              libelle: op.avenant.libelle,
              montant: op.avenant.montant,
              date: op.avenant.date ? versDate(op.avenant.date) : undefined,
            },
          })
          resultats.push(`avenant ajouté à ${st.nom}`)
        } else {
          await prisma.sousTraitant.update({
            where: { id: st.id },
            data: {
              ...(op.nom !== undefined ? { nom: op.nom } : {}),
              ...(op.contact !== undefined ? { contact: op.contact } : {}),
              ...(op.telephone !== undefined ? { telephone: op.telephone } : {}),
              ...(op.email !== undefined ? { email: op.email } : {}),
              ...(op.paiementDirect !== undefined ? { paiementDirect: op.paiementDirect } : {}),
              ...(op.montantMarche !== undefined ? { montantMarche: op.montantMarche } : {}),
              ...(op.commentaire !== undefined ? { commentaire: op.commentaire } : {}),
            },
          })
          resultats.push(`modifié ${st.nom}`)
        }
      }
      return { resultats }
    }
  )

  outil<{
    projetId: string
    facturations: {
      sousTraitant: string
      annee: number
      mois: number
      montant: number
      commentaire?: string
    }[]
  }>(
    'enregistrer_facturations_st',
    'Enregistre (ou remplace) des facturations mensuelles de sous-traitants — une par sous-traitant et par mois. `sousTraitant` : nom ou id.',
    PROJET.extend({
      facturations: z.array(
        z.object({
          sousTraitant: z.string(),
          annee: z.number().int(),
          mois: z.number().int().min(1).max(12),
          montant: z.number(),
          commentaire: z.string().optional(),
        })
      ),
    }),
    'suivi-st',
    async ({ projetId, facturations }, user) => {
      await verifierMembre(user.id, projetId)
      const resultats: string[] = []
      for (const f of facturations) {
        const st = await prisma.sousTraitant.findFirst({
          where: {
            projetId,
            OR: [{ id: f.sousTraitant }, { nom: { equals: f.sousTraitant, mode: 'insensitive' } }],
          },
        })
        if (!st) throw new Error(`Sous-traitant introuvable : ${f.sousTraitant}`)
        await prisma.facturationSousTraitant.upsert({
          where: {
            sousTraitantId_annee_mois: {
              sousTraitantId: st.id,
              annee: f.annee,
              mois: f.mois,
            },
          },
          update: { montant: f.montant, commentaire: f.commentaire },
          create: {
            sousTraitantId: st.id,
            annee: f.annee,
            mois: f.mois,
            montant: f.montant,
            commentaire: f.commentaire,
          },
        })
        resultats.push(`${st.nom} ${f.mois}/${f.annee} : ${f.montant} €`)
      }
      return { resultats }
    }
  )

  // ─── Journal ───────────────────────────────────────────────────────────────

  outil<{
    projetId: string
    operations: {
      action: 'creer' | 'modifier' | 'supprimer'
      id?: string
      date?: string
      titre?: string
      description?: string
      categorie?: string
      afficherFrise?: boolean
    }[]
  }>(
    'ecrire_evenements_journal',
    'Crée, modifie ou supprime des événements du journal de chantier. La catégorie est créée automatiquement si elle n’existe pas (couleurs VINCI).',
    PROJET.extend({
      operations: z.array(
        z.object({
          action: ACTION,
          id: z.string().optional(),
          date: z.string().optional().describe('AAAA-MM-JJ'),
          titre: z.string().optional(),
          description: z.string().optional(),
          categorie: z.string().optional(),
          afficherFrise: z.boolean().optional(),
        })
      ),
    }),
    'journal',
    async ({ projetId, operations }, user) => {
      await verifierMembre(user.id, projetId)
      const resultats: string[] = []

      async function resoudreCategorie(nom: string) {
        const existante = await prisma.categorieEvenement.findFirst({
          where: { projetId, nom: { equals: nom, mode: 'insensitive' } },
        })
        if (existante) return existante
        const total = await prisma.categorieEvenement.count({ where: { projetId } })
        const c = PALETTE_CATEGORIES[total % PALETTE_CATEGORIES.length]
        return prisma.categorieEvenement.create({
          data: {
            projetId,
            nom,
            couleurBg: c.bg,
            couleurBorder: c.border,
            couleurText: c.text,
            couleurPoint: c.point,
          },
        })
      }

      for (const op of operations) {
        if (op.action === 'creer') {
          if (!op.date || !op.titre) throw new Error('date et titre requis pour créer un événement')
          const categorie = op.categorie ? await resoudreCategorie(op.categorie) : null
          const ev = await prisma.evenementChantier.create({
            data: {
              projetId,
              date: versDate(op.date),
              titre: op.titre,
              description: op.description,
              categorie: categorie?.nom ?? op.categorie ?? 'Autre',
              categorieId: categorie?.id,
              afficherFrise: op.afficherFrise ?? true,
              source: 'mcp',
            },
          })
          resultats.push(`créé « ${ev.titre} » (${ev.id})`)
        } else {
          if (!op.id) throw new Error('id requis pour modifier/supprimer un événement')
          const ev = await prisma.evenementChantier.findFirst({
            where: { id: op.id, projetId },
          })
          if (!ev) throw new Error(`Événement introuvable (${op.id})`)
          if (op.action === 'supprimer') {
            await prisma.evenementChantier.delete({ where: { id: ev.id } })
            resultats.push(`supprimé « ${ev.titre} »`)
          } else {
            const categorie = op.categorie ? await resoudreCategorie(op.categorie) : undefined
            await prisma.evenementChantier.update({
              where: { id: ev.id },
              data: {
                ...(op.date !== undefined ? { date: versDate(op.date) } : {}),
                ...(op.titre !== undefined ? { titre: op.titre } : {}),
                ...(op.description !== undefined ? { description: op.description } : {}),
                ...(categorie ? { categorie: categorie.nom, categorieId: categorie.id } : {}),
                ...(op.afficherFrise !== undefined ? { afficherFrise: op.afficherFrise } : {}),
              },
            })
            resultats.push(`modifié « ${op.titre ?? ev.titre} »`)
          }
        }
      }
      return { resultats }
    }
  )

  // ─── Fiche écart ───────────────────────────────────────────────────────────

  outil<{
    projetId: string
    operations: {
      action: 'creer' | 'modifier' | 'supprimer'
      id?: string
      chapitre?: string
      estChapitre?: boolean
      etude?: string
      prevuDCE?: string
      phaseTransitoire?: string
      exe?: string
      impacts?: string
      delaisImpactes?: string
      coutImpactes?: string
    }[]
  }>(
    'ecrire_fiche_ecart',
    'Crée, modifie ou supprime des lignes de la fiche écart (estChapitre: true pour un titre de chapitre ; les lignes créées rejoignent la fin du chapitre indiqué).',
    PROJET.extend({
      operations: z.array(
        z.object({
          action: ACTION,
          id: z.string().optional(),
          chapitre: z.string().optional(),
          estChapitre: z.boolean().optional(),
          etude: z.string().optional(),
          prevuDCE: z.string().optional(),
          phaseTransitoire: z.string().optional(),
          exe: z.string().optional(),
          impacts: z.string().optional(),
          delaisImpactes: z.string().optional(),
          coutImpactes: z.string().optional(),
        })
      ),
    }),
    'journal',
    async ({ projetId, operations }, user) => {
      await verifierMembre(user.id, projetId)
      const resultats: string[] = []
      for (const op of operations) {
        if (op.action === 'creer') {
          const max = await prisma.ligneFicheEcart.aggregate({
            where: { projetId },
            _max: { ordre: true },
          })
          const ligne = await prisma.ligneFicheEcart.create({
            data: {
              projetId,
              chapitre: op.chapitre ?? '',
              estChapitre: op.estChapitre ?? false,
              etude: op.etude ?? '',
              prevuDCE: op.prevuDCE ?? '',
              phaseTransitoire: op.phaseTransitoire ?? '',
              exe: op.exe ?? '',
              impacts: op.impacts ?? '',
              delaisImpactes: op.delaisImpactes ?? '',
              coutImpactes: op.coutImpactes ?? '',
              ordre: (max._max.ordre ?? -1) + 1,
            },
          })
          resultats.push(`créée (${ligne.id})`)
        } else {
          if (!op.id) throw new Error('id requis pour modifier/supprimer une ligne')
          const ligne = await prisma.ligneFicheEcart.findFirst({
            where: { id: op.id, projetId },
          })
          if (!ligne) throw new Error(`Ligne introuvable (${op.id})`)
          if (op.action === 'supprimer') {
            await prisma.ligneFicheEcart.delete({ where: { id: ligne.id } })
            resultats.push(`supprimée ${ligne.id}`)
          } else {
            await prisma.ligneFicheEcart.update({
              where: { id: ligne.id },
              data: {
                ...(op.chapitre !== undefined ? { chapitre: op.chapitre } : {}),
                ...(op.etude !== undefined ? { etude: op.etude } : {}),
                ...(op.prevuDCE !== undefined ? { prevuDCE: op.prevuDCE } : {}),
                ...(op.phaseTransitoire !== undefined
                  ? { phaseTransitoire: op.phaseTransitoire }
                  : {}),
                ...(op.exe !== undefined ? { exe: op.exe } : {}),
                ...(op.impacts !== undefined ? { impacts: op.impacts } : {}),
                ...(op.delaisImpactes !== undefined ? { delaisImpactes: op.delaisImpactes } : {}),
                ...(op.coutImpactes !== undefined ? { coutImpactes: op.coutImpactes } : {}),
              },
            })
            resultats.push(`modifiée ${ligne.id}`)
          }
        }
      }
      return { resultats }
    }
  )

  // ─── Soudures (SA) ─────────────────────────────────────────────────────────

  const ChampsSoudure = {
    zoneTravaux: z.string().optional(),
    date: z.string().optional().describe('AAAA-MM-JJ'),
    poincon: z.string().optional(),
    pk: z.string().optional(),
    voie: z.string().optional(),
    fileGD: z.string().optional().describe('G ou D'),
    lacune: z.string().optional(),
    profilRail: z.string().optional(),
    nuanceAcier: z.string().optional(),
    e1: z.string().optional(),
    e2: z.string().optional(),
    meulageProfil: z.string().optional(),
    creuxZone: z.string().optional(),
    tracePointu: z.string().optional(),
    traceCreux: z.string().optional(),
    traceMeulage: z.string().optional(),
    observations: z.string().optional(),
    reception: z.string().optional().describe('OK, HS, Dir ou Dev'),
    raisonHS: z.string().optional(),
  }

  type SoudureOp = {
    action: 'creer' | 'modifier' | 'supprimer'
    id?: string
    [k: string]: unknown
  }

  outil<{ projetId: string; operations: SoudureOp[] }>(
    'ecrire_soudures',
    'Crée, modifie ou supprime des lignes du suivi de soudures (SA). `modifier`/`supprimer` : id (voir lire_soudures).',
    PROJET.extend({
      operations: z.array(
        z.object({ action: ACTION, id: z.string().optional(), ...ChampsSoudure })
      ),
    }),
    'sa',
    async ({ projetId, operations }, user) => {
      await verifierMembre(user.id, projetId)
      const resultats: string[] = []
      for (const op of operations) {
        const { action, id, date, ...champs } = op
        const donnees = {
          ...(champs as Record<string, string | undefined>),
          ...(date !== undefined ? { date: versDate(date as string) } : {}),
        }
        if (action === 'creer') {
          const max = await prisma.soudureAluminothermique.aggregate({
            where: { projetId },
            _max: { ordre: true },
          })
          const s = await prisma.soudureAluminothermique.create({
            data: { projetId, ...donnees, ordre: (max._max.ordre ?? -1) + 1 },
          })
          resultats.push(`créée ${s.zoneTravaux ?? ''} ${s.pk ?? ''} (${s.id})`)
        } else {
          if (!id) throw new Error('id requis pour modifier/supprimer une soudure')
          const s = await prisma.soudureAluminothermique.findFirst({
            where: { id, projetId },
          })
          if (!s) throw new Error(`Soudure introuvable (${id})`)
          if (action === 'supprimer') {
            await prisma.soudureAluminothermique.delete({ where: { id: s.id } })
            resultats.push(`supprimée ${s.id}`)
          } else {
            await prisma.soudureAluminothermique.update({ where: { id: s.id }, data: donnees })
            resultats.push(`modifiée ${s.id}`)
          }
        }
      }
      return { resultats }
    }
  )

  // ─── ARF ───────────────────────────────────────────────────────────────────

  const ChampsARF = {
    date: z.string().optional().describe('AAAA-MM-JJ'),
    posteNuit: z.boolean().optional(),
    voie: z.string().optional().describe('Ex. V1/VZ, V2/V4, VT'),
    typeFermeture: z.enum(['voie', 'catenaire']).optional(),
    heureDebutPrevue: z.string().optional().describe('HH:MM — fenêtre ITC du marché'),
    heureFinPrevue: z.string().optional().describe('HH:MM — fenêtre ITC du marché'),
    heureFinAccordee: z.string().optional().describe('HH:MM — dernière ARF du RJ SNCF'),
    heureDebut: z.string().optional().describe('HH:MM — début réel'),
    heureFin: z.string().optional().describe('HH:MM'),
    heureRestituee: z.string().optional().describe('HH:MM — restitution effective'),
    commentaire: z.string().optional(),
  }

  type ARFOp = { action: 'creer' | 'modifier' | 'supprimer'; id?: string; [k: string]: unknown }

  outil<{ projetId: string; operations: ARFOp[] }>(
    'ecrire_arf',
    'Crée, modifie ou supprime des lignes du suivi ARF/caténaire. Règles : réel = début réel → max(fin accordée, restitution) ; prévu voie = fenêtre ITC ; les lignes caténaire n’ont pas de prévu (dérivé : ARF voie +30 min / fin accordée voie −30 min).',
    PROJET.extend({
      operations: z.array(
        z.object({ action: ACTION, id: z.string().optional(), ...ChampsARF })
      ),
    }),
    'suivi-arf',
    async ({ projetId, operations }, user) => {
      await verifierMembre(user.id, projetId)
      const resultats: string[] = []
      for (const op of operations) {
        const { action, id, date, posteNuit, ...champs } = op
        const donnees = {
          ...(champs as Record<string, string | undefined>),
          ...(date !== undefined ? { date: versDate(date as string) } : {}),
          ...(posteNuit !== undefined ? { posteNuit: posteNuit as boolean } : {}),
        }
        if (action === 'creer') {
          if (date === undefined) throw new Error('date requise pour créer une ligne ARF')
          const max = await prisma.ligneARFManuelle.aggregate({
            where: { projetId },
            _max: { ordre: true },
          })
          const l = await prisma.ligneARFManuelle.create({
            data: {
              projetId,
              date: versDate(date as string),
              posteNuit: (posteNuit as boolean | undefined) ?? false,
              ...(champs as Record<string, string | undefined>),
              ordre: (max._max.ordre ?? -1) + 1,
            },
          })
          resultats.push(`créée ${l.voie ?? ''} ${l.typeFermeture} (${l.id})`)
        } else {
          if (!id) throw new Error('id requis pour modifier/supprimer une ligne ARF')
          const l = await prisma.ligneARFManuelle.findFirst({ where: { id, projetId } })
          if (!l) throw new Error(`Ligne ARF introuvable (${id})`)
          if (action === 'supprimer') {
            await prisma.ligneARFManuelle.delete({ where: { id: l.id } })
            resultats.push(`supprimée ${l.id}`)
          } else {
            await prisma.ligneARFManuelle.update({ where: { id: l.id }, data: donnees })
            resultats.push(`modifiée ${l.id}`)
          }
        }
      }
      return { resultats }
    }
  )

  // ─── Rapports journaliers ──────────────────────────────────────────────────

  outil<{
    projetId: string
    operations: {
      action: 'creer' | 'modifier' | 'supprimer'
      id?: string
      date?: string
      titre?: string
      nomChantier?: string
      posteNuit?: boolean
      heureDebutPrevue?: string
      heureFinPrevue?: string
      heureDebut?: string
      heureFin?: string
      heureRestituee?: string
      production?: string
      commentaire?: string
      valide?: boolean
      travaux?: { code: string; quantiteRealisee: number }[]
    }[]
  }>(
    'ecrire_rapports',
    'Crée, modifie ou supprime des rapports journaliers. `travaux` : quantités réalisées du jour par code DE (le reste est repris du DE).',
    PROJET.extend({
      operations: z.array(
        z.object({
          action: ACTION,
          id: z.string().optional(),
          date: z.string().optional().describe('AAAA-MM-JJ'),
          titre: z.string().optional(),
          nomChantier: z.string().optional(),
          posteNuit: z.boolean().optional(),
          heureDebutPrevue: z.string().optional(),
          heureFinPrevue: z.string().optional(),
          heureDebut: z.string().optional(),
          heureFin: z.string().optional(),
          heureRestituee: z.string().optional(),
          production: z.string().optional(),
          commentaire: z.string().optional(),
          valide: z.boolean().optional(),
          travaux: z
            .array(z.object({ code: z.string(), quantiteRealisee: z.number() }))
            .optional(),
        })
      ),
    }),
    'rapports',
    async ({ projetId, operations }, user) => {
      await verifierMembre(user.id, projetId)
      const resultats: string[] = []

      async function versTravaux(travaux?: { code: string; quantiteRealisee: number }[]) {
        if (!travaux) return undefined
        const lignesDE = await prisma.ligneDE.findMany({
          where: { projetId, estChapitre: false },
        })
        const parCode = new Map(lignesDE.map((l) => [l.code, l]))
        return travaux.map((t) => {
          const de = parCode.get(t.code)
          if (!de) throw new Error(`Code DE inconnu : ${t.code}`)
          return {
            ligneDeId: de.id,
            code: de.code,
            designation: de.designation,
            unite: de.unite,
            quantiteMarche: de.quantite,
            quantiteRealisee: t.quantiteRealisee,
          }
        })
      }

      for (const op of operations) {
        const travauxJson = await versTravaux(op.travaux)
        const donnees = {
          ...(op.titre !== undefined ? { titre: op.titre } : {}),
          ...(op.nomChantier !== undefined ? { nomChantier: op.nomChantier } : {}),
          ...(op.posteNuit !== undefined ? { posteNuit: op.posteNuit } : {}),
          ...(op.heureDebutPrevue !== undefined ? { heureDebutPrevue: op.heureDebutPrevue } : {}),
          ...(op.heureFinPrevue !== undefined ? { heureFinPrevue: op.heureFinPrevue } : {}),
          ...(op.heureDebut !== undefined ? { heureDebut: op.heureDebut } : {}),
          ...(op.heureFin !== undefined ? { heureFin: op.heureFin } : {}),
          ...(op.heureRestituee !== undefined ? { heureRestituee: op.heureRestituee } : {}),
          ...(op.production !== undefined ? { production: op.production } : {}),
          ...(op.commentaire !== undefined ? { commentaire: op.commentaire } : {}),
          ...(op.valide !== undefined ? { valide: op.valide } : {}),
          ...(travauxJson !== undefined ? { travaux: travauxJson } : {}),
        }
        if (op.action === 'creer') {
          if (!op.date) throw new Error('date requise pour créer un rapport')
          const r = await prisma.rapportJournalier.create({
            data: {
              projetId,
              date: versDate(op.date),
              posteNuit: op.posteNuit ?? false,
              redacteurId: user.id,
              dateRedaction: new Date(),
              ...donnees,
              travaux: travauxJson ?? [],
            },
          })
          resultats.push(`créé rapport du ${op.date} (${r.id})`)
        } else {
          if (!op.id) throw new Error('id requis pour modifier/supprimer un rapport')
          const r = await prisma.rapportJournalier.findFirst({
            where: { id: op.id, projetId },
          })
          if (!r) throw new Error(`Rapport introuvable (${op.id})`)
          if (op.action === 'supprimer') {
            await prisma.rapportJournalier.delete({ where: { id: r.id } })
            resultats.push(`supprimé rapport ${r.id}`)
          } else {
            await prisma.rapportJournalier.update({
              where: { id: r.id },
              data: {
                ...donnees,
                ...(op.date !== undefined ? { date: versDate(op.date) } : {}),
              },
            })
            resultats.push(`modifié rapport ${r.id}`)
          }
        }
      }
      return { resultats }
    }
  )

  // ─── Courriers ─────────────────────────────────────────────────────────────

  const ChampsCourrier = {
    reference: z.string().optional(),
    objet: z.string().optional(),
    type: z.enum(['lettre', 'compte-rendu', 'note', 'demande', 'autre']).optional(),
    corps: z.string().optional(),
    destinataire: z.string().optional(),
    copies: z.string().optional(),
    expediteur: z.string().optional(),
    lieu: z.string().optional(),
    modeEnvoi: z.string().optional(),
    signataireNom: z.string().optional(),
    signataireFonction: z.string().optional(),
    statut: z.enum(['brouillon', 'envoye']).optional(),
    dateEnvoi: z.string().optional().describe('AAAA-MM-JJ'),
  }

  type CourrierOp = {
    action: 'creer' | 'modifier' | 'supprimer'
    courrierId?: string
    dateEnvoi?: string
    [k: string]: unknown
  }

  outil<{ projetId: string; operations: CourrierOp[] }>(
    'ecrire_courriers',
    'Crée, modifie ou supprime des courriers de chantier (référence générée si absente ; statut brouillon par défaut).',
    PROJET.extend({
      operations: z.array(
        z.object({ action: ACTION, courrierId: z.string().optional(), ...ChampsCourrier })
      ),
    }),
    'courriers',
    async ({ projetId, operations }, user) => {
      await verifierMembre(user.id, projetId)
      const resultats: string[] = []
      for (const op of operations) {
        const { action, courrierId, dateEnvoi, ...champs } = op
        const donnees = {
          ...(champs as Record<string, string | undefined>),
          ...(dateEnvoi !== undefined ? { dateEnvoi: versDate(dateEnvoi) } : {}),
        }
        if (action === 'creer') {
          if (!champs.objet) throw new Error('objet requis pour créer un courrier')
          const nb = await prisma.courrierChantier.count({ where: { projetId } })
          const c = await prisma.courrierChantier.create({
            data: {
              projetId,
              reference: (champs.reference as string) ?? `C-${String(nb + 1).padStart(3, '0')}`,
              objet: champs.objet as string,
              type: (champs.type as string) ?? 'lettre',
              ...donnees,
            },
          })
          resultats.push(`créé ${c.reference} (${c.id})`)
        } else {
          if (!courrierId) throw new Error('courrierId requis pour modifier/supprimer')
          const c = await prisma.courrierChantier.findFirst({
            where: { id: courrierId, projetId },
          })
          if (!c) throw new Error(`Courrier introuvable (${courrierId})`)
          if (action === 'supprimer') {
            await prisma.courrierChantier.delete({ where: { id: c.id } })
            resultats.push(`supprimé ${c.reference}`)
          } else {
            await prisma.courrierChantier.update({ where: { id: c.id }, data: donnees })
            resultats.push(`modifié ${c.reference}`)
          }
        }
      }
      return { resultats }
    }
  )

  // ─── Compositions TTx ──────────────────────────────────────────────────────

  const VehiculeInput = z.object({
    type: z.string().describe('Ex. Loco, Wagon…'),
    designation: z.string(),
    nombre: z.number().int().min(1).default(1),
    nbEssieux: z.number().default(0),
    capEssieuxFreines: z.number().default(0),
    poidsEntrant: z.number().default(0),
    poidsSortant: z.number().default(0),
    longueur: z.number().default(0),
    capTraction: z.number().default(0),
    commentaires: z.string().default(''),
  })

  type CompositionOp = {
    action: 'creer' | 'modifier' | 'supprimer'
    id?: string
    titre?: string
    date?: string
    sens?: string
    vehicules?: {
      type: string
      designation: string
      nombre: number
      nbEssieux: number
      capEssieuxFreines: number
      poidsEntrant: number
      poidsSortant: number
      longueur: number
      capTraction: number
      commentaires: string
    }[]
  }

  outil<{ projetId: string; operations: CompositionOp[] }>(
    'ecrire_compositions',
    'Crée, modifie ou supprime des compositions TTx. `vehicules` : liste ordonnée (valeurs unitaires, multipliées par `nombre` dans les totaux).',
    PROJET.extend({
      operations: z.array(
        z.object({
          action: ACTION,
          id: z.string().optional(),
          titre: z.string().optional(),
          date: z.string().optional().describe('AAAA-MM-JJ'),
          sens: z.enum(['Paris → Province', 'Province → Paris']).optional(),
          vehicules: z.array(VehiculeInput).optional(),
        })
      ),
    }),
    'composition',
    async ({ projetId, operations }, user) => {
      await verifierMembre(user.id, projetId)
      const resultats: string[] = []
      for (const op of operations) {
        const vehicules = op.vehicules?.map((v, i) => ({
          id: `mcp${Date.now().toString(36)}${i}`,
          materielId: '',
          ...v,
        }))
        if (op.action === 'creer') {
          const c = await prisma.compositionTTx.create({
            data: {
              projetId,
              titre: op.titre,
              date: op.date ? versDate(op.date) : undefined,
              sens: op.sens ?? 'Paris → Province',
              vehicules: vehicules ?? [],
            },
          })
          resultats.push(`créée ${c.titre ?? c.id}`)
        } else {
          if (!op.id) throw new Error('id requis pour modifier/supprimer une composition')
          const c = await prisma.compositionTTx.findFirst({
            where: { id: op.id, projetId },
          })
          if (!c) throw new Error(`Composition introuvable (${op.id})`)
          if (op.action === 'supprimer') {
            await prisma.compositionTTx.delete({ where: { id: c.id } })
            resultats.push(`supprimée ${c.titre ?? c.id}`)
          } else {
            await prisma.compositionTTx.update({
              where: { id: c.id },
              data: {
                ...(op.titre !== undefined ? { titre: op.titre } : {}),
                ...(op.date !== undefined ? { date: versDate(op.date) } : {}),
                ...(op.sens !== undefined ? { sens: op.sens } : {}),
                ...(vehicules !== undefined ? { vehicules } : {}),
              },
            })
            resultats.push(`modifiée ${op.titre ?? c.titre ?? c.id}`)
          }
        }
      }
      return { resultats }
    }
  )
}
