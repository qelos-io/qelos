import { app as getApp } from '@qelos/api-kit'
import { managePlugins } from './manage-plugins';
import { playPlugins } from './play-plugins';
import eventsRouter, { loadEventsStreamRoute } from './events';
import { integrationsRouter } from './integrations';
import { integrationSourcesRouter } from './integration-sources';
import { integrationToolsRouter } from './integration-tools';
import { dataManipulationRouter } from './data-manipulation';
import { lambdasRouter } from './lambdas';
import { webhooksRouter } from './webhooks';

export async function loadRoutes() {
  const app = getApp()
  app.use(managePlugins());
  await loadEventsStreamRoute();
  app.use(eventsRouter);
  app.use(integrationSourcesRouter());
  app.use(integrationsRouter());
  app.use(integrationToolsRouter());
  app.use(dataManipulationRouter());
  app.use(lambdasRouter());
  app.use(webhooksRouter());

  app.use(playPlugins());
}
