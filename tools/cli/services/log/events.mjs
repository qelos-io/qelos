import { yellow, blue } from '../utils/logger.mjs';

const PAGE_SIZE = 100;
const MAX_PAGES = 100;
export const FOLLOW_INTERVAL_MS = 5000;

const UNIT_MS = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };

/** Parses "30", "30m", "2h", "1d", "45s" into milliseconds. Bare numbers are minutes. */
export function parseTime(value) {
  const match = /^(\d+(?:\.\d+)?)\s*([smhd]?)$/i.exec(String(value ?? '').trim());
  if (!match) {
    throw new Error(`Invalid --time "${value}". Use a number of minutes or a unit, e.g. 30m, 2h, 1d.`);
  }
  return Number(match[1]) * UNIT_MS[(match[2] || 'm').toLowerCase()];
}

/** Fetches every event in [from, to] (newest-first pages) and returns them oldest-first. */
export async function fetchEvents(sdk, filters, from, to) {
  const events = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const answer = await sdk.events.getList({
      ...filters,
      from: from.toISOString(),
      to: to.toISOString(),
      page,
      limit: PAGE_SIZE,
    });
    // one page, `{ events }`; earlier services answered the list itself
    const batch = Array.isArray(answer) ? answer : answer?.events;
    if (!Array.isArray(batch)) throw new Error('Unexpected answer from the events API');
    if (batch.length === 0) break;
    events.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return events.reverse();
}

/**
 * What `--metadata` asked for: `undefined` when not given, an empty list for everything, otherwise the
 * paths given, as `a,b.c` or by repeating the option.
 */
export function parseMetadataPaths(option) {
  if (option === undefined) return undefined;
  return [option].flat().join(',').split(',').map((path) => path.trim()).filter(Boolean);
}

const valueAt = (source, path) =>
  path.split('.').reduce((value, key) => (value && Object.hasOwn(value, key) ? value[key] : undefined), source);

/** The paths an event's metadata has, with their values. */
export function pickMetadata(metadata, paths) {
  return Object.fromEntries(paths.map((path) => [path, valueAt(metadata, path)]).filter(([, value]) => value !== undefined));
}

/** fields of the event itself that can be asked for by name, next to its metadata */
const EVENT_FIELDS = ['user', 'workspace'];

/** strings stay bare unless that would blur where they end */
const inline = (value) => (typeof value === 'string' && /^[^\s"\p{C}]+$/u.test(value) ? value : JSON.stringify(value));

/** One event as `log` prints it, with the metadata asked for. */
export function renderEvent(event, { json, paths, compact } = {}) {
  if (!paths) return json ? JSON.stringify(event) : formatEvent(event);
  const picked = paths.length ? pickMetadata(event.metadata, paths) : event.metadata ?? {};
  if (json) return JSON.stringify({ ...event, metadata: picked });
  if (!paths.length) {
    if (compact) return `${formatEvent(event)} ${JSON.stringify(picked)}`;
    return `${formatEvent(event)}\n${JSON.stringify(picked, null, 2).replace(/^/gm, '  ')}`;
  }
  // the metadata wins when it has the same name
  const fields = Object.fromEntries(paths.filter((path) => EVENT_FIELDS.includes(path) && event[path]).map((path) => [path, event[path]]));
  return [formatEvent(event), ...Object.entries({ ...fields, ...picked }).map(([path, value]) => `${path}=${inline(value)}`)].join(' ');
}

export function formatEvent(event) {
  const time = new Date(event.created).toISOString();
  const head = `${event._id} ${time} ${blue(`[${event.kind}]`)} ${yellow(event.source)} ${event.eventName}`;
  return event.description ? `${head} - ${event.description}` : head;
}

export function formatEventDetails(event, { compact } = {}) {
  return JSON.stringify(event, null, compact ? undefined : 2);
}
