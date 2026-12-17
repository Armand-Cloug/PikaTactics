import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance } from 'fastify';
import { jsonSchemaTransform } from 'fastify-type-provider-zod';

/** Spécification OpenAPI générée depuis les schémas Zod des routes. */
export async function registerApiDocs(app: FastifyInstance, withUi = true): Promise<void> {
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
    hideUntagged: false,
  });
  if (withUi) {
    await app.register(fastifySwaggerUi, { routePrefix: '/api/docs', staticCSP: true });
  }
}
