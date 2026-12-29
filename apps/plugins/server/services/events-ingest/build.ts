import PlatformEvent, { IEvent } from '../../models/event';
import logger from '../logger';

/** The events of a request body, as they are going to be stored. Invalid ones are dropped. */
export function buildEvents(items: any[], tenant: string, fromPlugin: boolean): IEvent[] {
  return items.flatMap(item => {
    const event = new PlatformEvent(item);
    event.tenant = tenant;
    if (fromPlugin && event.source && !event.source.startsWith('plugin:')) {
      event.source = 'plugin:' + event.source;
    }
    const error = event.validateSync();
    if (error) {
      logger.error('dropped an invalid event', error.message);
      return [];
    }
    return [event];
  });
}
