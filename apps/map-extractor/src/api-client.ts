import {
  extractedEconomyResponseSchema,
  extractedMapResponseSchema,
  extractorClaimResponseSchema,
  extractorProgressResponseSchema,
  type ExtractedEconomyInput,
  type ExtractedMapInput,
  type ExtractorClaimResponse,
  type ExtractorProgress,
  type MapExtractionOutcome,
  type extractorFinishSchema,
} from '@pika-tactics/validation';
import type { z } from 'zod';

export type FinishInput = z.input<typeof extractorFinishSchema>;

export class ExtractorApiError extends Error {
  override readonly name = 'ExtractorApiError';
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Appels du service vers l'API (routes /internal/map-extractor). */
export interface ExtractorApi {
  claim(version: string): Promise<ExtractorClaimResponse['job']>;
  progress(jobId: string, body: ExtractorProgress): Promise<{ cancelRequested: boolean }>;
  uploadMap(jobId: string, slug: string, body: ExtractedMapInput): Promise<MapExtractionOutcome>;
  uploadEconomy(
    jobId: string,
    body: ExtractedEconomyInput,
  ): Promise<{ outcome: 'created' | 'unchanged'; version: number }>;
  finish(jobId: string, body: FinishInput): Promise<void>;
}

export class HttpExtractorApi implements ExtractorApi {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly timeoutMs = 30_000,
  ) {}

  private async request(method: string, path: string, body: unknown): Promise<unknown> {
    const response = await fetch(new URL(`/internal/map-extractor${path}`, this.baseUrl), {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (response.status === 204) return null;
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error =
        typeof payload === 'object' && payload !== null && 'error' in payload
          ? (payload as { error: { code?: unknown; message?: unknown } }).error
          : {};
      throw new ExtractorApiError(
        response.status,
        typeof error.code === 'string' ? error.code : 'HTTP_ERROR',
        typeof error.message === 'string' ? error.message : `HTTP ${response.status}`,
      );
    }
    return payload;
  }

  async claim(version: string) {
    const payload = await this.request('POST', '/claim', { version });
    return extractorClaimResponseSchema.parse(payload).job;
  }

  async progress(jobId: string, body: ExtractorProgress) {
    const payload = await this.request('POST', `/jobs/${encodeURIComponent(jobId)}/progress`, body);
    return extractorProgressResponseSchema.parse(payload);
  }

  async uploadMap(jobId: string, slug: string, body: ExtractedMapInput) {
    const payload = await this.request(
      'PUT',
      `/jobs/${encodeURIComponent(jobId)}/maps/${encodeURIComponent(slug)}`,
      body,
    );
    return extractedMapResponseSchema.parse(payload).outcome;
  }

  async uploadEconomy(jobId: string, body: ExtractedEconomyInput) {
    const payload = await this.request('PUT', `/jobs/${encodeURIComponent(jobId)}/economy`, body);
    return extractedEconomyResponseSchema.parse(payload);
  }

  async finish(jobId: string, body: FinishInput) {
    await this.request('POST', `/jobs/${encodeURIComponent(jobId)}/finish`, body);
  }
}
