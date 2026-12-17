/**
 * Compteurs techniques minimaux, exposés sur /api/metrics (protégé par jeton)
 * pour une supervision externe (Zabbix HTTP agent). Aucune donnée personnelle.
 */
export class Metrics {
  readonly startedAt = Date.now();
  private readonly byStatusClass = new Map<string, number>();
  private readonly durations: number[] = [];
  rateLimited = 0;
  authFailures = 0;
  logins = 0;

  record(statusCode: number, durationMs: number): void {
    const key = `${Math.floor(statusCode / 100)}xx`;
    this.byStatusClass.set(key, (this.byStatusClass.get(key) ?? 0) + 1);
    this.durations.push(durationMs);
    if (this.durations.length > 1000) this.durations.shift();
  }

  snapshot() {
    const sorted = [...this.durations].sort((a, b) => a - b);
    const pick = (q: number) =>
      sorted.length ? (sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0) : 0;
    const memory = process.memoryUsage();
    return {
      uptimeSeconds: Math.round((Date.now() - this.startedAt) / 1000),
      requests: Object.fromEntries(this.byStatusClass),
      latencyMs: {
        p50: Math.round(pick(0.5)),
        p95: Math.round(pick(0.95)),
        p99: Math.round(pick(0.99)),
      },
      rateLimited: this.rateLimited,
      authFailures: this.authFailures,
      logins: this.logins,
      memory: { rssBytes: memory.rss, heapUsedBytes: memory.heapUsed },
    };
  }
}
