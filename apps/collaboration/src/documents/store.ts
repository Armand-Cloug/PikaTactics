import { z } from 'zod';

/** `strategy:<identifiant>:<époque>` (ADR 0016). */
const DOCUMENT_NAME = /^strategy:([a-z0-9]{20,32}):(0|[1-9]\d{0,8})$/;

export function parseDocumentName(name: string): { strategyId: string; epoch: number } | null {
  const match = DOCUMENT_NAME.exec(name);
  if (!match?.[1] || !match[2]) return null;
  return { strategyId: match[1], epoch: Number(match[2]) };
}

/** Document remplacé entre-temps (nouvelle époque) : la session est périmée. */
export class StaleDocumentError extends Error {
  readonly reason = 'stale';
  constructor() {
    super('stale');
  }
}

const loadedSchema = z.object({
  epoch: z.number().int(),
  state: z.string().nullable(),
  document: z.unknown(),
});
const storedSchema = z.object({ revision: z.number().int(), epoch: z.number().int() });

export interface DocumentStoreOptions {
  apiUrl: string;
  internalToken: string;
  fetchImpl?: typeof fetch;
}

/**
 * Persistance des documents par l'API, seule à écrire en base. Toute
 * réponse inattendue est une erreur (le document reste en mémoire et
 * l'enregistrement sera retenté) ; 409 = session périmée.
 */
export class DocumentStore {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: DocumentStoreOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private url(name: string) {
    return new URL(`/internal/collab/documents/${encodeURIComponent(name)}`, this.options.apiUrl);
  }

  private headers() {
    return {
      'content-type': 'application/json',
      authorization: `Bearer ${this.options.internalToken}`,
    };
  }

  async load(name: string): Promise<{ state: Uint8Array | null; document: unknown }> {
    const response = await this.fetchImpl(this.url(name), {
      headers: this.headers(),
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 409 || response.status === 404) throw new StaleDocumentError();
    if (!response.ok) throw new Error(`chargement refusé (${response.status})`);
    const data = loadedSchema.parse(await response.json());
    return {
      state: data.state === null ? null : new Uint8Array(Buffer.from(data.state, 'base64')),
      document: data.document,
    };
  }

  async store(
    name: string,
    input: {
      state: Uint8Array;
      document: unknown;
      editorId: string | null;
      kind: 'initial' | 'update' | 'compact';
    },
  ): Promise<{ revision: number; epoch: number }> {
    const response = await this.fetchImpl(this.url(name), {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify({
        state: Buffer.from(input.state).toString('base64'),
        document: input.document,
        editorId: input.editorId,
        kind: input.kind,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 409 || response.status === 404) throw new StaleDocumentError();
    if (!response.ok) throw new Error(`enregistrement refusé (${response.status})`);
    return storedSchema.parse(await response.json());
  }
}
