import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestContext {
  requestId?: string;
  ip?: string;
  userAgent?: string;
  actorId?: string;
  actorRole?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const requestContext = {
  run<T>(ctx: RequestContext, fn: () => T): T {
    return storage.run(ctx, fn);
  },
  get(): RequestContext {
    return storage.getStore() ?? {};
  },
  /** Called by the auth guard once the actor is known. */
  setActor(actorId: string, actorRole: string): void {
    const store = storage.getStore();
    if (store) {
      store.actorId = actorId;
      store.actorRole = actorRole;
    }
  },
};
