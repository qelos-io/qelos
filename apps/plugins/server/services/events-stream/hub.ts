import logger from '../logger';
import { compareIds, Entry, EventsTransport } from './transport';
import { isWanted, StreamedEvent, Viewer } from './viewer';

/** What the hub needs from an HTTP response. */
export interface Connection {
  write(chunk: string): unknown;
  end(): unknown;
  destroy(): unknown;
  writableLength: number;
  on(event: 'close', listener: () => void): unknown;
}

export interface HubOptions {
  heartbeat: number;
  /** a connection is closed after this long, so the client authenticates again */
  maxAge: number;
  maxConnectionsPerUser: number;
  /** how long a tenant stays watched after its last listener, to cover a reconnect */
  historyTtl: number;
  /** bytes a slow client may leave unread */
  maxBuffered: number;
}

/** how long an event may take to reach a replica, so a position is never moved past one on its way */
const DELIVERY_MARGIN = 5000;

interface Client {
  viewer: Viewer;
  connection: Connection;
  /** live events wait here while missed ones are replayed */
  pending?: Entry[];
}

const frame = ({ id, event }: Entry) => `id: ${id}\ndata: ${JSON.stringify(event)}\n\n`;

export function createHub(transport: EventsTransport, options: HubOptions) {
  const tenants = new Map<string, Set<Client>>();
  const connectionsPerUser = new Map<string, number>();

  function send(client: Client, chunk: string) {
    if (client.connection.writableLength > options.maxBuffered) {
      // it can resume from its last event id
      client.connection.destroy();
      return;
    }
    client.connection.write(chunk);
  }

  function deliver(entry: Entry) {
    let chunk: string | undefined;
    for (const client of tenants.get(entry.event.tenant) || []) {
      if (!isWanted(client.viewer, entry.event)) continue;
      if (client.pending) {
        client.pending.push(entry);
      } else {
        send(client, chunk ||= frame(entry));
      }
    }
  }

  const failed = (err: Error) => logger.error('failed to keep the events stream watched', err.message);
  let renewal: ReturnType<typeof setInterval> | undefined;

  /** keeps the marks of this replica's listeners, and learns those of the others */
  async function renew() {
    await Promise.all([...tenants.keys()].map((tenant) => transport.watch(tenant)));
    await transport.reload();
  }

  /** Streams to the connection until it closes. Resolves `false` when the user holds too many. */
  async function add(connection: Connection, viewer: Viewer, open: () => void, lastEventId?: string): Promise<boolean> {
    const userKey = `${viewer.tenant}:${viewer.userId}`;
    const count = connectionsPerUser.get(userKey) || 0;
    if (count >= options.maxConnectionsPerUser) return false;
    connectionsPerUser.set(userKey, count + 1);

    const client: Client = { viewer, connection, pending: [] };
    const clients = tenants.get(viewer.tenant) || new Set<Client>();
    tenants.set(viewer.tenant, clients.add(client));

    // a quiet stream still moves the position to resume from, so it does not look older than the history
    let cursor = '';
    const beat = setInterval(() => {
      const position = `${Date.now() - DELIVERY_MARGIN}-0`;
      const moved = !client.pending && compareIds(position, cursor) > 0;
      send(client, moved ? `: ping\nid: ${position}\n\n` : ': ping\n\n');
    }, options.heartbeat);
    const expiry = setTimeout(() => connection.end(), options.maxAge);
    connection.on('close', () => {
      clearInterval(beat);
      clearTimeout(expiry);
      clients.delete(client);
      if (!clients.size) tenants.delete(viewer.tenant);
      // its events are kept a while longer, for the client to come back to
      transport.watch(viewer.tenant).catch(failed);
      const left = connectionsPerUser.get(userKey)! - 1;
      left ? connectionsPerUser.set(userKey, left) : connectionsPerUser.delete(userKey);
    });

    const recorded = await transport.watch(viewer.tenant);
    cursor = lastEventId || await transport.lastId();
    open();
    send(client, 'retry: 3000\n\n');

    if (lastEventId) {
      const { entries, trimmed } = await transport.since(lastEventId);
      // nobody was listening until now, so what happened meanwhile was not recorded
      if (trimmed || !recorded) send(client, 'event: gap\ndata: {}\n\n');
      for (const entry of entries) {
        cursor = entry.id;
        if (isWanted(viewer, entry.event)) send(client, frame(entry));
      }
    }
    // gives the client a position to resume from even before its first event. Everything until a
    // moment ago was just sent, so an idle stream starts from there
    const recent = `${Date.now() - DELIVERY_MARGIN}-0`;
    if (compareIds(recent, cursor) > 0) cursor = recent;
    send(client, `id: ${cursor}\n\n`);

    for (const entry of client.pending!) {
      if (compareIds(entry.id, cursor) > 0) send(client, frame(entry));
    }
    client.pending = undefined;
    return true;
  }

  return {
    add,
    async start() {
      await transport.listen(deliver);
      renewal = setInterval(() => renew().catch(failed), options.historyTtl / 3);
    },
    wants: (tenant: string) => transport.isWatched(tenant),
    publish: (event: StreamedEvent) => transport.publish(event),
    async close() {
      clearInterval(renewal);
      for (const clients of tenants.values()) {
        for (const client of clients) client.connection.end();
      }
      await transport.close();
    },
  };
}

export type Hub = ReturnType<typeof createHub>;
