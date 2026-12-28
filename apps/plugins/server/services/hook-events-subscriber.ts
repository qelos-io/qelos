import { IEvent } from '../models/event';
import Plugin, { IPlugin } from '../models/plugin';
import { clearPluginAccessToken, getPluginToken } from './tokens-management';
import { fetchPlugin } from './plugins-call';
import logger from './logger';
import Integration, { IIntegration } from '../models/integration';
import { IntegrationSourceKind } from '@qelos/global-types';
import { callIntegrationTarget } from './integration-target-call';
import { hookEvents } from './hook-events';
import { executeDataManipulation } from './data-manipulation-service';

const ALL = '*';

function executePluginsSubscribedWebhooks(platformEvent: IEvent, awaitedPlugins: IPlugin[]) {
  const emittedEventContent = JSON.stringify(platformEvent.toObject());

  Promise.all(awaitedPlugins.map(async plugin => {
    const hooks: { hookUrl: string }[] = [];

    plugin.subscribedEvents.forEach(subscribedEvent => {
      let shouldHook = false;
      if (!subscribedEvent.eventName) {
        subscribedEvent.eventName = ALL;
      }
      if (subscribedEvent.source && subscribedEvent.kind && subscribedEvent.eventName) { // plugin filled all values
        if ((subscribedEvent.source === platformEvent.source || subscribedEvent.source === ALL) &&
          (subscribedEvent.kind === platformEvent.kind || subscribedEvent.kind === ALL) &&
          (subscribedEvent.eventName === platformEvent.eventName || subscribedEvent.eventName === ALL)) {
          shouldHook = true;
        }
      } else if (!subscribedEvent.source && subscribedEvent.kind === platformEvent.kind) { // no source, only kind
        shouldHook = true;
      } else if (!subscribedEvent.kind && subscribedEvent.source === platformEvent.source) { // only by source, no matter the kind
        shouldHook = true;
      }

      if (shouldHook) {
        hooks.push({ hookUrl: subscribedEvent.hookUrl })
      }
    })

    if (hooks.length) {
      const accessToken = await getPluginToken(plugin)

      async function callHooks () {
        await Promise.all(hooks.map(({ hookUrl }) => {
          return fetchPlugin({
            url: hookUrl,
            method: 'POST',
            tenant: plugin.tenant,
            accessToken,
            body: emittedEventContent
          }).then(res => {
            if (res.status === 407) {
              throw new Error('Invalid token')
            }
            return res
          })
        }))
      }

      try {
        await callHooks()
      } catch (err: any) {
        if (err?.message === 'Invalid token') {
          await clearPluginAccessToken(plugin.tenant, plugin.apiPath);
          await callHooks();
        }
      }
    }
  })).catch(() => null);
}

function executeIntegrationsOperations(platformEvent: IEvent, awaitedIntegrations: IIntegration[]) {
  const event = JSON.parse(JSON.stringify(platformEvent.toObject()));
  Promise.all(awaitedIntegrations.map(async integration => {
    if (integration.trigger.details.source !== platformEvent.source && integration.trigger.details.source !== ALL) {
      return;
    }
    if (integration.trigger.details.kind !== platformEvent.kind && integration.trigger.details.kind !== ALL) {
      return;
    }
    if (integration.trigger.details.eventName !== platformEvent.eventName && integration.trigger.details.eventName !== ALL) {
      return;
    }
    logger.log('calculating integration data');
    // every step in data manipulation should be executed in order, asynchronously
    const calculatedData = await executeDataManipulation(platformEvent.tenant, event, integration.dataManipulation);

    logger.log('calculated integration data', typeof calculatedData);

    if (calculatedData.abort) {
      return;
    }

    // trigger integration target using calculated data:
    await callIntegrationTarget(platformEvent.tenant, calculatedData, integration.target, integration.targetManipulation);
  })).catch((err) => logger.error('failed to execute integration', err));
}

const distinct = (events: IEvent[], key: 'source' | 'kind' | 'eventName') => Array.from(new Set(events.map(event => event[key])));

/** Whether any of the three values of an event is named: what the database is asked to match. */
const mentions = (entry: Partial<Record<'source' | 'kind' | 'eventName', string>> | undefined, event: IEvent) =>
  !!entry && (entry.source === event.source || entry.kind === event.kind || entry.eventName === event.eventName);

async function dispatchTenantEvents(tenant: string, events: IEvent[]) {
  const sources = distinct(events, 'source');
  const kinds = distinct(events, 'kind');
  const eventNames = distinct(events, 'eventName');

  const [plugins, integrations] = await Promise.all([
    Plugin.find({
      $and: [
        { tenant },
        {
          $or: [
            { 'subscribedEvents.source': { $in: sources } },
            { 'subscribedEvents.kind': { $in: kinds } },
            { 'subscribedEvents.eventName': { $in: eventNames } },
          ]
        }
      ]
    }).lean(),
    Integration.find({
      active: true,
      $and: [
        {
          tenant,
          'kind.0': IntegrationSourceKind.Qelos,
          'trigger.operation': 'webhook',
        },
        {
          $or: [
            { 'trigger.details.source': { $in: sources } },
            { 'trigger.details.kind': { $in: kinds } },
            { 'trigger.details.eventName': { $in: eventNames } },
          ]
        }
      ]
    }).populate('trigger.source').lean()
  ]);

  for (const event of events) {
    const awaitedPlugins = plugins.filter(plugin => plugin.subscribedEvents.some(subscribed => mentions(subscribed, event)));
    const awaitedIntegrations = integrations.filter(integration => mentions((integration as any).trigger.details, event));

    if (awaitedPlugins.length) {
      executePluginsSubscribedWebhooks(event, awaitedPlugins as IPlugin[]);
    }
    if (awaitedIntegrations.length) {
      executeIntegrationsOperations(event, awaitedIntegrations as unknown as IIntegration[]);
    }
  }
}

let pending: IEvent[] = [];

function flush() {
  const byTenant = new Map<string, IEvent[]>();
  for (const event of pending) {
    byTenant.set(event.tenant, [...(byTenant.get(event.tenant) || []), event]);
  }
  pending = [];
  for (const [tenant, events] of byTenant) {
    dispatchTenantEvents(tenant, events).catch(err => logger.error('failed to dispatch events', err));
  }
}

hookEvents.on('hook', (platformEvent: IEvent) => {
  if (!pending.length) queueMicrotask(flush);
  pending.push(platformEvent);
});
