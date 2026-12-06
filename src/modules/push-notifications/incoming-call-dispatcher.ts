import type { IncomingCallTarget } from './incoming-call-push.service';
export class IncomingCallDispatcher {
  private entries = new Map<string, { target: IncomingCallTarget; cancelled: boolean; task: Promise<void> }>();
  constructor(private send: (target: IncomingCallTarget, type: 'incoming_call' | 'call_cancelled') => Promise<void>) {}
  ring(target: IncomingCallTarget): void {
    for (const [key, entry] of this.entries) if (entry.target.expiresAt + 60000 < Date.now()) this.entries.delete(key);
    const key = `${target.id}:${target.userId}`;
    if (this.entries.has(key) || this.entries.size >= 10000 || target.expiresAt <= Date.now()) return;
    const task = Promise.resolve().then(() => this.send(target, 'incoming_call')).catch(() => console.error('[Call Push] incoming delivery failed', { callId: target.id }));
    this.entries.set(key, { target, cancelled: false, task });
  }
  cancel(callId: string, extension?: string): void {
    for (const entry of this.entries.values()) {
      if (entry.target.id !== callId || entry.cancelled || (extension && entry.target.extension !== extension)) continue;
      entry.cancelled = true;
      entry.task = entry.task.then(() => this.send(entry.target, 'call_cancelled')).catch(() => console.error('[Call Push] cancellation failed', { callId }));
    }
  }
  get(callId: string, userId: string, organizationId: string): IncomingCallTarget | null {
    const entry = this.entries.get(`${callId}:${userId}`);
    return entry && !entry.cancelled && entry.target.organizationId === organizationId && entry.target.expiresAt > Date.now() ? entry.target : null;
  }
}
