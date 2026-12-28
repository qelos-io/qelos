import { compareIds, Entry, EventsTransport } from './transport';
import { canSee, EventPattern, StreamedEvent, Viewer } from './visibility';

/** What the hub needs from an HTTP response. */
export interface Connection {
  write(chunk: string): unknown;
  end(): unknown;
  destroy(): unknown;
  writableLength: number;
  on(event: 'close', listener: () => void): unknown;
}

export interface HubOptions {
  userEvents: EventPattern[];
  heartbeat: number;
  /** a connection is closed after this long, so the client authenticates again */
  maxAge: number;
  maxConnectionsPerUser: number;
  /** bytes a slow client may leave unread */
  maxBuffered: number;
}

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
      if (!canSee(client.viewer, entry.event, options.userEvents)) continue;
      if (client.pending) {
        client.pending.push(entry);
      } else {
        send(client, chunk ||= frame(entry));
      }
    }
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

    const beat = setInterval(() => send(client, ': ping\n\n'), options.heartbeat);
    const expiry = setTimeout(() => connection.end(), options.maxAge);
    connection.on('close', () => {
      clearInterval(beat);
      clearTimeout(expiry);
      clients.delete(client);
      if (!clients.size) tenants.delete(viewer.tenant);
      const left = connectionsPerUser.get(userKey)! - 1;
      left ? connectionsPerUser.set(userKey, left) : connectionsPerUser.delete(userKey);
    });

    let cursor = lastEventId || await transport.lastId();
    open();
    send(client, 'retry: 3000\n\n');

    if (lastEventId) {
      const { entries, trimmed } = await transport.since(lastEventId);
      if (trimmed) send(client, 'event: gap\ndata: {}\n\n');
      for (const entry of entries) {
        cursor = entry.id;
        if (canSee(viewer, entry.event, options.userEvents)) send(client, frame(entry));
      }
    }
    // gives the client a position to resume from even before its first event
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
    },
    publish: (event: StreamedEvent) => transport.publish(event),
    async close() {
      for (const clients of tenants.values()) {
        for (const client of clients) client.connection.end();
      }
      await transport.close();
    },
  };
}

export type Hub = ReturnType<typeof createHub>;
