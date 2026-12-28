/** A listener of the stream, always a privileged user of the tenant, and what they asked for. */
export interface Viewer {
  tenant: string;
  userId: string;
  filters: Partial<Record<'kind' | 'eventName' | 'source' | 'user' | 'workspace', string[]>>;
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

/** where an event may name its workspace, as the list of past events looks for it */
const workspacesOf = ({ workspace, metadata }: StreamedEvent) =>
  [workspace, metadata?.workspace, metadata?.workspace?._id, metadata?.workspaceId];

/** Events never cross tenants. Within one, only the filters narrow them. */
export function isWanted({ tenant, filters }: Viewer, event: StreamedEvent): boolean {
  return event.tenant === tenant
    && (['kind', 'eventName', 'source', 'user'] as const).every(key => !filters[key] || filters[key]!.includes(event[key]!))
    && (!filters.workspace || workspacesOf(event).some(id => filters.workspace!.includes(id)));
}
