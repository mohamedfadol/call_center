export class PbxSessionCoordinator {
  private readonly queues = new Map<
    string,
    { tail: Promise<void>; count: number }
  >();
  async acquire(key: string): Promise<() => void> {
    let queue = this.queues.get(key);
    if (!queue) {
      queue = { tail: Promise.resolve(), count: 0 };
      this.queues.set(key, queue);
    }
    if (queue.count >= 32) throw new Error("PBX session queue full");
    const previous = queue.tail;
    let unlock!: () => void;
    queue.tail = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    queue.count++;
    await previous;
    const entry = queue;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      entry.count--;
      unlock();
      if (!entry.count && this.queues.get(key) === entry)
        this.queues.delete(key);
    };
  }
}
export const pbxSessionCoordinator = new PbxSessionCoordinator();
