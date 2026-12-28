/** Who is listening, and what they asked for. */
export interface Viewer {
  tenant: string;
  userId: string;
  workspaceId?: string;
  /** privileged users see every event of their tenant */
  all: boolean;
  filters: Partial<Record<'kind' | 'eventName' | 'source', string[]>>;
}

export interface StreamedEvent {
  _id?: string;
  tenant: string;
  user?: string;
  workspace?: string;
  source: string;
  kind: string;
  eventName: string;
  description?: string;
  metadata?: any;
  created?: string | Date;
}

/** `source:kind:eventName`, where each part may be `*` */
export type EventPattern = [string, string, string];

export function parsePatterns(value = ''): EventPattern[] {
  return value.split(',').map(entry => entry.trim()).filter(Boolean).map(entry => {
    // kinds and event names may not hold a colon, sources may (`plugin:name`)
    const parts = entry.split(':');
    if (parts.length < 3) {
      throw new Error(`invalid event pattern "${entry}", expected source:kind:eventName`);
    }
    const eventName = parts.pop()!;
    const kind = parts.pop()!;
    return [parts.join(':'), kind, eventName];
  });
}

const matches = (pattern: string, value: string) => pattern === '*' || pattern === value;

export function workspaceOf(event: StreamedEvent): string | undefined {
  const workspace = event.workspace || event.metadata?.workspace?._id || event.metadata?.workspace || event.metadata?.workspaceId;
  return workspace ? String(workspace) : undefined;
}

/**
 * A regular user gets an event only when its type was opened to users, and it belongs to them
 * or to their active workspace. Everything else is hidden.
 */
export function canSee(viewer: Viewer, event: StreamedEvent, userEvents: EventPattern[]): boolean {
  if (event.tenant !== viewer.tenant) return false;

  for (const key of ['kind', 'eventName', 'source'] as const) {
    if (viewer.filters[key] && !viewer.filters[key]!.includes(event[key])) return false;
  }
  if (viewer.all) return true;

  const isOpen = userEvents.some(([source, kind, eventName]) =>
    matches(source, event.source) && matches(kind, event.kind) && matches(eventName, event.eventName));
  if (!isOpen) return false;

  return (!!viewer.userId && String(event.user || '') === viewer.userId)
    || (!!viewer.workspaceId && workspaceOf(event) === viewer.workspaceId);
}
