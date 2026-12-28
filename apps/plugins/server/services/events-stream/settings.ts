import { parsePatterns } from './visibility';

export function getStreamSettings(env: NodeJS.ProcessEnv = process.env) {
  const number = (key: string, fallback: number) => Number(env[key]) || fallback;

  return {
    userEvents: parsePatterns(env.EVENTS_STREAM_USER_EVENTS),
    heartbeat: number('EVENTS_STREAM_HEARTBEAT', 25_000),
    maxAge: number('EVENTS_STREAM_MAX_AGE', 15 * 60_000),
    maxConnectionsPerUser: number('EVENTS_STREAM_MAX_CONNECTIONS', 10),
    maxBuffered: 1024 * 1024,
    /** how many recent events are kept for clients that reconnect */
    history: number('EVENTS_STREAM_HISTORY', 10_000),
    key: env.EVENTS_STREAM_KEY || 'qelos:events-stream',
  };
}
