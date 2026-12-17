import { z } from 'zod';

const decisionSchema = z.object({
  allowed: z.boolean(),
  readOnly: z.boolean(),
  reason: z.string().optional(),
  user: z.object({ id: z.string(), name: z.string() }).optional(),
});
export type AccessDecision = z.infer<typeof decisionSchema>;

export interface AuthorizeOptions {
  apiUrl: string;
  internalToken: string;
  sessionToken: string;
  documentName: string;
  fetchImpl?: typeof fetch;
}

/**
 * Demande à l'API (seule autorité) si la session peut ouvrir le document.
 * Toute erreur ou réponse inattendue vaut refus (fail closed).
 */
export async function authorizeDocumentAccess(options: AuthorizeOptions): Promise<AccessDecision> {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(new URL('/internal/collab/authorize', options.apiUrl), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${options.internalToken}`,
      },
      body: JSON.stringify({
        sessionToken: options.sessionToken,
        documentName: options.documentName,
      }),
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return { allowed: false, readOnly: true, reason: 'API_ERROR' };
    const parsed = decisionSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : { allowed: false, readOnly: true, reason: 'API_ERROR' };
  } catch {
    return { allowed: false, readOnly: true, reason: 'API_UNAVAILABLE' };
  }
}
