/** A listener of the stream, always a privileged user of the tenant, and what they asked for. */
export interface Viewer {
  tenant: string;
  userId: string;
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

/** Events never cross tenants. Within one, only the filters narrow them. */
export function isWanted(viewer: Viewer, event: StreamedEvent): boolean {
  return event.tenant === viewer.tenant
    && (['kind', 'eventName', 'source'] as const).every(key => !viewer.filters[key] || viewer.filters[key]!.includes(event[key]));
}
