/**
 * Promise-based clients over the two workers.
 *
 * Each request carries a unique id and the worker echoes it back, so several
 * requests can be in flight at once (model loading while a previous generation
 * is still streaming, for example) without responses crossing wires.
 */

export class WorkerClosedError extends Error {
  constructor(kind: string) {
    super(`The ${kind} worker is not running. Reload the page and try again.`);
    this.name = 'WorkerClosedError';
  }
}

interface Pending {
  resolve: (message: unknown) => void;
  reject: (error: Error) => void;
  onMessage?: (message: never) => void;
}

let counter = 0;
export function nextRequestId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

/**
 * Generic bridge. Concrete clients below narrow the message types, so call
 * sites get real types instead of `any`.
 */
export class WorkerBridge<Request, Response extends { type: string }> {
  private worker: Worker | null;
  private readonly createWorker: () => Worker;
  private readonly kind: string;
  private readonly terminalTypes: ReadonlySet<string>;
  private pending = new Map<string, Pending>();
  private restarts = 0;
  private crashHandler: (() => void) | null = null;

  constructor(options: {
    kind: string;
    createWorker: () => Worker;
    /** Response types that finish a request. */
    terminalTypes: string[];
  }) {
    this.kind = options.kind;
    this.createWorker = options.createWorker;
    this.terminalTypes = new Set(options.terminalTypes);
    this.worker = null;
    this.spawn();
  }

  private spawn(): Worker {
    const worker = this.createWorker();

    worker.addEventListener('message', (event: MessageEvent<Response>) => {
      const message = event.data;
      const requestId = (message as { requestId?: string }).requestId;
      if (!requestId) return;

      const entry = this.pending.get(requestId);
      if (!entry) return;

      if (!this.terminalTypes.has(message.type)) {
        entry.onMessage?.(message as never);
        return;
      }

      this.pending.delete(requestId);
      entry.resolve(message);
    });

    worker.addEventListener('error', (event) => {
      this.restarts += 1;
      const reason = event.message || 'Unknown worker error';
      this.failAll(new Error(`${this.kind} worker crashed: ${reason}`));
      this.worker = null;
      this.crashHandler?.();
    });

    this.worker = worker;
    return worker;
  }

  private failAll(error: Error): void {
    for (const entry of this.pending.values()) entry.reject(error);
    this.pending.clear();
  }

  get restartCount(): number {
    return this.restarts;
  }

  get isRunning(): boolean {
    return this.worker !== null;
  }

  setCrashHandler(handler: (() => void) | null): void {
    this.crashHandler = handler;
  }

  /**
   * Sends `request` and resolves with the terminal response for its id.
   * Intermediate messages are forwarded to `onMessage`.
   */
  send(request: Request & { requestId: string }, onMessage?: (message: Response) => void): Promise<Response> {
    if (!this.worker) {
      this.spawn();
    }

    return new Promise<Response>((resolve, reject) => {
      this.pending.set(request.requestId, {
        resolve: resolve as (message: unknown) => void,
        reject,
        onMessage: onMessage as ((message: never) => void) | undefined,
      });

      try {
        this.worker?.postMessage(request);
      } catch (error) {
        this.pending.delete(request.requestId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.failAll(new WorkerClosedError(this.kind));
  }
}
