import { IN_GAME_ROLES } from '@pika-tactics/types';
import { z } from 'zod';
import {
  DEFAULT_THRESHOLDS,
  buyThresholdsSchema,
  classifyBuy,
  estimateOpponent,
  forecast,
  opponentInputSchema,
  type BuyClassification,
  type ForecastResult,
  type OpponentEstimate,
} from './analysis';
import {
  emptyLoadout,
  loadoutSchema,
  purchaseSchema,
  simulateBuy,
  type BuyResult,
} from './purchase';
import { sideAtRound } from './round';
import {
  ECONOMY_SIDES,
  itemIdSchema,
  otherSide,
  type EconomyRules,
  type EconomySide,
} from './rules';

export const SCENARIO_LIMITS = {
  players: 5,
  proposals: 4,
  purchases: 60,
  priorities: 12,
} as const;

const playerId = z.string().regex(/^p[1-5]$/);

export const scenarioPlayerSchema = z
  .object({
    id: playerId,
    name: z.string().trim().min(1).max(24),
    role: z.enum(IN_GAME_ROLES).nullable(),
    money: z.number().int().min(0).max(100_000),
    loadout: loadoutSchema,
    priorities: z.array(itemIdSchema).max(SCENARIO_LIMITS.priorities),
    keepMinimum: z.number().int().min(0).max(100_000),
  })
  .strict();
export type ScenarioPlayer = z.infer<typeof scenarioPlayerSchema>;

export const proposalSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]{1,12}$/),
    name: z.string().trim().min(1).max(40),
    purchases: z.array(purchaseSchema).max(SCENARIO_LIMITS.purchases),
  })
  .strict();
export type Proposal = z.infer<typeof proposalSchema>;

export const scenarioDocumentSchema = z
  .object({
    schemaVersion: z.literal(1),
    side: z.enum(ECONOMY_SIDES),
    round: z.number().int().min(1).max(60),
    lossCounter: z.number().int().min(0).max(11),
    players: z
      .array(scenarioPlayerSchema)
      .length(SCENARIO_LIMITS.players)
      .refine(
        (players) => new Set(players.map((player) => player.id)).size === players.length,
        'Joueur en double',
      ),
    proposals: z
      .array(proposalSchema)
      .min(1)
      .max(SCENARIO_LIMITS.proposals)
      .refine(
        (proposals) => new Set(proposals.map((proposal) => proposal.id)).size === proposals.length,
        'Proposition en double',
      ),
    activeProposal: z.string(),
    allowDrops: z.boolean(),
    plantOnLoss: z.boolean(),
    thresholds: buyThresholdsSchema,
    opponent: opponentInputSchema,
    notes: z.string().max(2000),
  })
  .strict()
  .superRefine((document, ctx) => {
    if (!document.proposals.some((proposal) => proposal.id === document.activeProposal)) {
      ctx.addIssue({ code: 'custom', path: ['activeProposal'], message: 'Proposition inconnue' });
    }
    const ids = new Set(document.players.map((player) => player.id));
    document.proposals.forEach((proposal, index) => {
      for (const purchase of proposal.purchases) {
        if (
          !ids.has(purchase.playerId) ||
          (purchase.forPlayerId && !ids.has(purchase.forPlayerId))
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['proposals', index],
            message: 'Joueur inconnu dans un achat',
          });
          return;
        }
      }
    });
  });
export type ScenarioDocument = z.infer<typeof scenarioDocumentSchema>;

/** Objets cités par un scénario (contrôle contre le référentiel). */
export function scenarioItems(document: ScenarioDocument): Set<string> {
  const ids = new Set<string>();
  for (const player of document.players) {
    const { loadout } = player;
    for (const id of [
      loadout.primary,
      loadout.secondary,
      ...loadout.grenades,
      ...player.priorities,
    ]) {
      if (id) ids.add(id);
    }
  }
  for (const proposal of document.proposals) {
    for (const purchase of proposal.purchases) ids.add(purchase.item);
  }
  return ids;
}

/** Scénario initial : début de mi-temps, argent de départ, pistolet par défaut. */
export function createScenarioDocument(
  rules: EconomyRules,
  side: EconomySide,
  names: readonly string[],
  proposalName: string,
): ScenarioDocument {
  return {
    schemaVersion: 1,
    side,
    round: 1,
    lossCounter: rules.lossBonus.startingLosses,
    players: Array.from({ length: SCENARIO_LIMITS.players }, (_, index) => ({
      id: `p${index + 1}`,
      name: names[index] ?? `P${index + 1}`,
      role: null,
      money: rules.money.start,
      loadout: emptyLoadout(rules, side),
      priorities: [],
      keepMinimum: 0,
    })),
    proposals: [{ id: 'a', name: proposalName, purchases: [] }],
    activeProposal: 'a',
    allowDrops: true,
    plantOnLoss: false,
    thresholds: DEFAULT_THRESHOLDS,
    opponent: { enabled: false, fromHalfStart: true, firstRound: 1, observations: [], notes: '' },
    notes: '',
  };
}

export interface ProposalEvaluation {
  id: string;
  name: string;
  buy: BuyResult;
  classification: BuyClassification;
  forecast: ForecastResult;
  rejected: number;
}

export interface ScenarioEvaluation {
  proposals: ProposalEvaluation[];
  opponent: OpponentEstimate | null;
}

/** Évalue toutes les propositions d'un scénario (achats, catégorie, prévision) et l'adversaire. */
export function evaluateScenario(
  rules: EconomyRules,
  document: ScenarioDocument,
): ScenarioEvaluation {
  const fullBuyCost = document.thresholds.fullMin;
  const opponent = document.opponent.enabled
    ? estimateOpponent(
        rules,
        document.opponent,
        // Camp adverse au premier round observé (changements de camp gérés par l'estimation).
        otherSide(sideAtRound(rules, document, document.opponent.firstRound)),
        document.thresholds,
        fullBuyCost,
      )
    : null;
  const proposals = document.proposals.map((proposal): ProposalEvaluation => {
    const buy = simulateBuy(rules, document.side, document.players, proposal.purchases);
    return {
      id: proposal.id,
      name: proposal.name,
      buy,
      classification: classifyBuy(
        rules,
        document.round,
        buy,
        document.thresholds,
        opponent?.perPlayer.max ?? null,
      ),
      forecast: forecast(
        rules,
        {
          round: document.round,
          side: document.side,
          lossCounter: document.lossCounter,
          money: buy.players.map((player) => player.remaining),
        },
        { horizon: 3, plantOnLoss: document.plantOnLoss, fullBuyCost },
      ),
      rejected: buy.lines.filter((line) => !line.ok).length,
    };
  });
  return { proposals, opponent };
}
