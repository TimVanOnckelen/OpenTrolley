import { EventEmitter } from "node:events";

/**
 * In-process typed domain events (same idea as Famlin's events.ts). They are
 * emitted AFTER the database transaction committed, handlers run
 * fire-and-forget and their errors are swallowed: a failing subscriber must
 * never fail or roll back the request that caused the event.
 */
export type AppEvents = {
  /** A household's sync sequence advanced (hint only, carries no data). */
  "sync.changed": { householdId: string; serverSeq: string };
  /**
   * A user's sessions, role or account state changed; live connections must
   * re-authenticate. `sessionId` narrows it to one session when known.
   */
  "access.changed": { userId: string; sessionId?: string };
  /** A new member joined a household (invitation redeemed). */
  "member.joined": { householdId: string; userId: string };
};

export type EventName = keyof AppEvents;
export type EventHandler<K extends EventName> = (
  payload: AppEvents[K],
) => void | Promise<void>;

export class EventBus {
  private readonly emitter = new EventEmitter();

  constructor(
    private readonly onError: (error: unknown, event: EventName) => void = () =>
      undefined,
  ) {
    this.emitter.setMaxListeners(50);
  }

  /** Subscribes; returns an unsubscribe function. */
  on<K extends EventName>(event: K, handler: EventHandler<K>): () => void {
    const wrapped = (payload: AppEvents[K]): void => {
      try {
        const result = handler(payload);
        if (result instanceof Promise)
          result.catch((error: unknown) => this.onError(error, event));
      } catch (error) {
        this.onError(error, event);
      }
    };
    this.emitter.on(event, wrapped);
    return () => this.emitter.off(event, wrapped);
  }

  emit<K extends EventName>(event: K, payload: AppEvents[K]): void {
    this.emitter.emit(event, payload);
  }

  listenerCount(event: EventName): number {
    return this.emitter.listenerCount(event);
  }

  removeAllListeners(): void {
    this.emitter.removeAllListeners();
  }
}

declare module "fastify" {
  interface FastifyInstance {
    events: EventBus;
  }
}
