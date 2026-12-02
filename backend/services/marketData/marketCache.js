export class MarketCache {
  values = new Map();
  pending = new Map();

  hasFresh(key) {
    const value = this.values.get(key);
    return Boolean(value && value.expiresAt > Date.now());
  }

  readFresh(key) {
    const value = this.values.get(key);
    return value && value.expiresAt > Date.now() ? value.value : null;
  }

  async getOrLoad(key, ttlMs, loader) {
    const cached = this.values.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    if (this.pending.has(key)) return this.pending.get(key);
    const pending = Promise.resolve().then(loader).then((value) => {
      this.values.set(key, { value, expiresAt: Date.now() + ttlMs });
      if (this.values.size > 500) this.values.delete(this.values.keys().next().value);
      return value;
    }).catch((error) => {
      if (cached && cached.value !== undefined) {
        console.warn(`[MarketCache] Loader failed for "${key}", serving stale cache: ${error.message}`);
        return cached.value;
      }
      throw error;
    }).finally(() => this.pending.delete(key));
    this.pending.set(key, pending);
    return pending;
  }
}
export const marketCache = new MarketCache();
