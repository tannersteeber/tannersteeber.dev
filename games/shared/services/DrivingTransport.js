const canonical = (value) => JSON.stringify(value, (_, item) => item && typeof item === 'object' &&
  !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);

// Retain the exact request before I/O. A missing response must never create a new source/key.
export class DrivingTransport {
  constructor({ storage, key, send, getSession, accept, uuid, action = 'driving' }) {
    Object.assign(this, { storage, key, send, getSession, accept, uuid, action });
    this.inFlight = null;
  }
  pending() {
    const raw = this.storage.getItem(this.key);
    return raw ? JSON.parse(raw) : null;
  }
  async submit(batch) {
    const session = this.getSession();
    if (!session) throw new Error('Start a run first');
    let pending = this.pending();
    const revision = pending?.request.session === session.id && pending.request.sequence === batch.sequence
      ? pending.request.revision : session.revision;
    const request = { action: this.action, session: session.id, revision, ...batch };
    if (pending && canonical(pending.request) !== canonical(request)) {
      throw Object.assign(new Error('A checkpoint is pending. Reload accepted progress.'), { code: '40001' });
    }
    if (!pending) {
      pending = { request, key: this.uuid() };
      this.storage.setItem(this.key, JSON.stringify(pending));
    }
    return this.recover();
  }
  async recover() {
    if (this.inFlight) return this.inFlight;
    const pending = this.pending();
    if (!pending) return null;
    this.inFlight = (async () => {
      const result = await this.send({ ...pending.request, key: pending.key });
      await this.accept(result, pending.request.session);
      this.storage.removeItem(this.key);
      return result;
    })();
    try { return await this.inFlight; }
    finally { this.inFlight = null; }
  }
}
