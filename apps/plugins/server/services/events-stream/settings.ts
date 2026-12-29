/** On wherever there is a Redis to run it on, unless `EVENTS_STREAM` is `false`. */
export function isEventsStreamEnabled(env: NodeJS.ProcessEnv = process.env) {
  if (env.EVENTS_STREAM === 'false') return false;
  return env.EVENTS_STREAM === 'true' || !!(env.EVENTS_STREAM_REDIS_URL || env.REDIS_URL || env.REDIS_HOST);
}

export function getStreamSettings(env: NodeJS.ProcessEnv = process.env) {
  const number = (key: string, fallback: number) => Number(env[key]) || fallback;

  return {
    heartbeat: number('EVENTS_STREAM_HEARTBEAT', 25_000),
    maxAge: number('EVENTS_STREAM_MAX_AGE', 15 * 60_000),
    maxConnectionsPerUser: number('EVENTS_STREAM_MAX_CONNECTIONS', 100),
    maxBuffered: 1024 * 1024,
    /** recent events are kept only to cover a reconnect: this long, and at most this many */
    historyTtl: number('EVENTS_STREAM_HISTORY_TTL', 60_000),
    history: number('EVENTS_STREAM_HISTORY', 10_000),
    key: env.EVENTS_STREAM_KEY || 'qelos:events-stream',
  };
}
