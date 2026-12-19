import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import { economyRulesSchema, scenarioDocumentSchema } from '@pika-tactics/economy-engine';
import type { FastifyInstance } from 'fastify';
import { jsonSchemaTransform, jsonSchemaTransformObject } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  compactMatchSchema,
  leetifyMatchSchema,
  leetifyPlayerStatsSchema,
  leetifyProfileSchema,
} from '../modules/analytics/leetify.schemas';

/** Schémas volumineux publiés une fois dans `components.schemas` et référencés (`$ref`). */
const NAMED_SCHEMAS = [
  [economyRulesSchema, 'EconomyRules'],
  [scenarioDocumentSchema, 'EconomyScenarioDocument'],
  [leetifyProfileSchema, 'LeetifyProfile'],
  [leetifyPlayerStatsSchema, 'LeetifyPlayerStats'],
  [leetifyMatchSchema, 'LeetifyMatch'],
  [compactMatchSchema, 'LeetifyCompactMatch'],
] as const;

/** Spécification OpenAPI générée depuis les schémas Zod des routes. */
export async function registerApiDocs(app: FastifyInstance, withUi = true): Promise<void> {
  for (const [schema, id] of NAMED_SCHEMAS) {
    if (!z.globalRegistry.has(schema)) z.globalRegistry.add(schema, { id });
  }
  await app.register(fastifySwagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Pika Tactics API',
        description:
          'API REST de Pika Tactics. Authentification par cookie de session (Steam OpenID). ' +
          'Les mutations exigent l’en-tête `x-pika-csrf: 1`.',
        version: app.env.APP_VERSION,
      },
      servers: [{ url: '/' }],
      components: {
        securitySchemes: {
          sessionCookie: { type: 'apiKey', in: 'cookie', name: 'pika_session' },
        },
      },
    },
    transform: jsonSchemaTransform,
    transformObject: jsonSchemaTransformObject,
    hideUntagged: false,
  });
  if (withUi) {
    await app.register(fastifySwaggerUi, { routePrefix: '/api/docs', staticCSP: true });
  }
}
