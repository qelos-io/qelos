import { jsonResponse, MockHttpError, type RouteContext, type Router } from '../router/router.js';
import type { Doc, MockState } from '../state/mock-state.js';
import { authenticate, type AuthContext } from '../auth/authenticate.js';
import { isPrivilegedUser } from '../auth/accounts.js';

/**
 * Platform events (`sdk.events` of the administrator SDK), following `apps/plugins`: administrators read them,
 * administrators and plugins dispatch them. A refused caller gets an empty `401`.
 */

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const TOTAL_CAP = 10000;
const MAX_PER_REQUEST = 500;
const DAY = 24 * 60 * 60 * 1000;
const FIELDS = ['user', 'workspace', 'source', 'kind', 'eventName', 'description', 'metadata', 'created'];
/** endpoints of the service the mock does not implement; they must not be read as event ids */
const NOT_IMPLEMENTED = ['filter-options', 'count', 'overview', 'sum'];

/** The start of a `period`; null for `all-time`. Unknown values mean the last week. */
function periodStart(period: string): number | null {
  if (period === 'all-time') return null;
  const date = new Date();
  if (period === 'last-day') return date.getTime() - DAY;
  if (period === 'last-month') return date.setMonth(date.getMonth() - 1);
  if (period === 'last-year') return date.setFullYear(date.getFullYear() - 1);
  return date.getTime() - 7 * DAY;
}

/** a seeded event without a date counts as just created */
const createdAt = (event: Doc) => (event.created ? new Date(event.created).getTime() : Date.now());

function filter(query: URLSearchParams): (event: Doc) => boolean {
  const exact = ['kind', 'eventName', 'source']
    .map((key) => [key, query.get(key) ?? '*'] as const)
    .filter(([, value]) => value !== '*');
  const user = query.get('user');
  const workspace = query.get('workspace');
  const search = query.get('search')?.toLowerCase();
  const from = query.get('from');
  const to = query.get('to');
  const since = from || to ? (from ? new Date(from).getTime() : null) : periodStart(query.get('period') ?? 'last-week');
  const until = to ? new Date(to).getTime() : null;

  return (event) =>
    exact.every(([key, value]) => String(event[key]) === value) &&
    (!user || event.user === user) &&
    (!workspace ||
      [event.workspace, event.metadata?.workspace, event.metadata?.workspace?._id, event.metadata?.workspaceId].includes(workspace)) &&
    (!search || JSON.stringify(event).toLowerCase().includes(search)) &&
    (since === null || createdAt(event) >= since) &&
    (until === null || createdAt(event) <= until);
}

/** where an event may name its workspace, as the list of past events looks for it */
const workspacesOf = ({ workspace, metadata }: Doc) => [workspace, metadata?.workspace, metadata?.workspace?._id, metadata?.workspaceId];

/**
 * The events to come, as server sent events (`sdk.events.subscribe`). Every event stays in the mock, so a
 * reconnect resumes from its last id with nothing missed; after `reset()` it is told of the gap, as the service
 * tells a client whose missed events are no longer kept. Unlike the service, connections are not limited or expired.
 */
function eventsStream(state: MockState, request: Request, query: URLSearchParams): Response {
  // a text search needs the database: better refused than answered with every event
  if (query.get('search')) return jsonResponse({ message: 'the events stream cannot filter by search' }, 400);

  const wanted = (['kind', 'eventName', 'source', 'user', 'workspace'] as const).flatMap((key) => {
    const values = query.getAll(key).join(',').split(',').filter((v) => v && v !== '*' && v !== 'undefined');
    return values.length ? [[key, values] as const] : [];
  });
  const matches = (event: Doc) =>
    wanted.every(([key, values]) => (key === 'workspace' ? workspacesOf(event) : [event[key]]).some((v) => values.includes(v)));

  const encoder = new TextEncoder();
  const lastEventId = request.headers.get('last-event-id') || query.get('lastEventId') || '';
  let stop = () => {};

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => controller.enqueue(encoder.encode(chunk));
      // an id is the event's position among all stored events
      let position = state.events.size;
      const frame = (event: Doc, at: number) => `id: ${at}-0\ndata: ${JSON.stringify(event)}\n\n`;

      send('retry: 3000\n\n');
      const resume = /^(\d+)-\d+$/.exec(lastEventId);
      if (resume) {
        const from = Number(resume[1]);
        if (from > position) send('event: gap\ndata: {}\n\n');
        else state.events.list().slice(from).forEach((event, i) => matches(event) && send(frame(event, from + i + 1)));
      }
      send(`id: ${position}-0\n\n`);

      const unsubscribe = state.events.onInsert((event) => {
        position = state.events.size;
        if (matches(event)) send(frame(event, position));
      });
      const end = () => {
        stop();
        controller.close();
      };
      stop = () => {
        unsubscribe();
        request.signal.removeEventListener('abort', end);
      };
      request.signal.addEventListener('abort', end, { once: true });
      if (request.signal.aborted) end();
    },
    cancel: () => stop(),
  });

  return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
}

export function eventRoutes(router: Router, state: MockState) {
  const allowed = (may: (auth: AuthContext) => boolean, handler: (ctx: RouteContext, auth: AuthContext) => unknown) => (ctx: RouteContext) => {
    const auth = authenticate(ctx.request, state);
    return auth && may(auth) ? handler(ctx, auth) : new Response(null, { status: 401 });
  };
  const admin = (auth: AuthContext) => isPrivilegedUser(auth.user);
  const isPlugin = (auth: AuthContext) => !!auth.user.roles?.includes('plugin');

  router.register('GET', '/api/events', allowed(admin, ({ query, request }) => {
    if (request.headers.get('accept')?.includes('text/event-stream')) return eventsStream(state, request, query);
    const limit = Math.max(1, Math.min(MAX_LIMIT, Number(query.get('limit') ?? undefined) || DEFAULT_LIMIT));
    const page = Number(query.get('page')) || 0;
    const matching = state.events.list(filter(query)).sort((a, b) => createdAt(b) - createdAt(a));
    const total = Math.min(matching.length, TOTAL_CAP);
    const skip = Math.max(0, page * limit);
    return {
      events: matching.slice(skip, skip + limit),
      total,
      totalCapped: matching.length > TOTAL_CAP || undefined,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }));

  router.register('GET', '/api/events/:eventId', allowed(admin, ({ params }) => {
    if (NOT_IMPLEMENTED.includes(params.eventId)) {
      throw new MockHttpError(404, `Mock Qelos API does not implement GET /api/events/${params.eventId}`, 'QELOS_MOCK_NOT_IMPLEMENTED');
    }
    return jsonResponse(state.events.get(params.eventId) ?? null);
  }));

  // like the service: one event or a list of them, answer 200 with no body, and drop what it could not store
  router.register('POST', '/api/events', allowed((auth) => admin(auth) || isPlugin(auth), async (ctx, auth) => {
    const items: any[] = [(await ctx.json()) ?? {}].flat();
    if (items.length > MAX_PER_REQUEST) {
      return jsonResponse({ message: `a request holds up to ${MAX_PER_REQUEST} events` }, 400);
    }
    for (const body of items) {
      const event: Record<string, any> = Object.fromEntries(FIELDS.filter((f) => body?.[f] !== undefined).map((f) => [f, body[f]]));
      if (event.source && isPlugin(auth) && !String(event.source).startsWith('plugin:')) event.source = `plugin:${event.source}`;
      if (event.source && event.kind && event.eventName) {
        state.events.insert({ metadata: {}, created: new Date().toISOString(), ...event, tenant: state.settings.tenantId });
      }
    }
    return new Response(null, { status: 200 });
  }));
}
