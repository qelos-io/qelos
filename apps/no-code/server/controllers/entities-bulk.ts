/**
 * Bulk create, update and delete of blueprint entities. Every item passes the same validation,
 * permissions, limitations and events as a single request, with the database work batched.
 * Not atomic: each item succeeds or fails on its own.
 */
import { CRUDOperation, PermissionScope } from '@qelos/global-types';
import { getScopeToCurrentUser, ResponseError } from '@qelos/api-kit';
import { bulkMaxItems } from '../../config';
import { IBlueprint } from '../models/blueprint';
import { IBlueprintEntity } from '../models/blueprint-entity';
import { getEntityModel } from '../services/entity-storage.service';
import { getEntityQuery } from '../services/entities.service';
import { getUserPermittedScopes } from '../services/entities-permissions.service';
import { findMissingRelations } from '../services/entity-bulk.service';
import { getBlueprint } from '../services/blueprints.service';
import logger from '../services/logger';
import {
  applyEntityMetadata,
  createEntityIdentifier,
  emitEntityEvent,
  flattenMetadata,
  getApplicableLimits,
  getAuditItem,
  markWrappedResponseDeprecated,
  shouldFlattenResponse,
} from './entities';

type Operation = CRUDOperation.CREATE | CRUDOperation.UPDATE | CRUDOperation.DELETE;

interface ItemResult {
  index: number;
  status: number;
  identifier?: string;
  entity?: any;
  message?: string;
}

/** update mappings run a process per entity, so only a few are prepared at a time */
const PREPARE_CONCURRENCY = 10;
const EVENTS_CONCURRENCY = 20;

export function canUseBulk(user: any, blueprint: IBlueprint, operation: Operation) {
  if (!user || !blueprint.bulk?.[operation]) {
    return false;
  }
  return user.roles.includes('admin')
    || !!blueprint.bulk.roles?.some(role => role === '*' || user.roles.includes(role));
}

/** Rejects callers the blueprint does not let use this bulk operation. CRUD permissions still apply after it. */
export function allowBulk(operation: Operation) {
  return (req, res, next) => {
    if (!req.user) {
      res.status(401).json({ message: 'you must be logged in to use bulk operations' }).end();
    } else if (!canUseBulk(req.user, req.blueprint, operation)) {
      res.status(403).json({ message: 'bulk operation not permitted' }).end();
    } else {
      next();
    }
  };
}

/** The scopes of the caller and the items of the request, or `null` when a response was already sent. */
function readRequest(req, res, operation: Operation, field: 'items' | 'identifiers') {
  const permittedScopes = getUserPermittedScopes(req.user, req.blueprint, operation, getScopeToCurrentUser(req));
  if (!(permittedScopes === true || permittedScopes.length > 0)) {
    res.status(403).json({ message: 'not permitted' }).end();
    return null;
  }
  const items = req.body?.[field];
  if (!Array.isArray(items) || !items.length || items.length > bulkMaxItems) {
    res.status(400).json({ message: `${field} has to be an array of 1 to ${bulkMaxItems} values` }).end();
    return null;
  }
  return { permittedScopes: permittedScopes as PermissionScope[] | true, items };
}

function failure(index: number, err: any, identifier?: string): ItemResult {
  if (err instanceof ResponseError) {
    return { index, identifier, status: err.status, message: err.responseMessage };
  }
  logger.error('bulk entity operation failed', err);
  return { index, identifier, status: 500, message: 'something went wrong with entity' };
}

async function inChunks<T>(items: T[], size: number, task: (item: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(task));
  }
}

function respond(req, res, results: ItemResult[]) {
  results.sort((a, b) => a.index - b.index);
  const succeeded = results.filter(result => result.status === 200).length;
  res.status(200).json({ succeeded, failed: results.length - succeeded, results }).end();
}

function toResponseEntity(entity: any, shouldFlat: boolean) {
  const { auditInfo, _id, __v, ...response } = entity;
  response.id = response.identifier;
  if (shouldFlat) {
    flattenMetadata(response);
  }
  return response;
}

type Prepared = { index: number, entity: IBlueprintEntity, modifiedFields?: string[] };

async function rejectMissingRelations(req, blueprint: IBlueprint, prepared: Prepared[], results: ItemResult[]) {
  const missing = await findMissingRelations(req.headers.tenant, blueprint, prepared.map(item => item.entity), getBlueprint);
  return prepared.filter(({ index, entity }) => {
    const message = missing.get(entity);
    if (message) {
      results.push({ index, status: 406, message });
    }
    return !message;
  });
}

/** Runs an unordered write, and returns the items that the database accepted. */
async function write(prepared: Prepared[], results: ItemResult[], run: () => Promise<unknown>): Promise<Prepared[]> {
  if (!prepared.length) return prepared;
  try {
    await run();
    return prepared;
  } catch (err: any) {
    const writeErrors: { index: number }[] = [err.writeErrors || []].flat();
    logger.error('bulk entity write failed', err);
    // without per item errors there is no telling what was written
    const failed = new Set(writeErrors.length ? writeErrors.map(error => error.index) : prepared.map((_, i) => i));
    return prepared.filter((item, position) => {
      if (failed.has(position)) {
        results.push({ index: item.index, status: 500, message: 'something went wrong with entity' });
      }
      return !failed.has(position);
    });
  }
}

/** Writes the results of the saved items, and dispatches their events after the response. */
function finish(req, res, operation: 'create' | 'update', saved: Prepared[], results: ItemResult[]) {
  const blueprint: IBlueprint = req.blueprint;
  const shouldFlat = shouldFlattenResponse(req);
  if (!shouldFlat) {
    markWrappedResponseDeprecated(req, res);
  }
  for (const { index, entity } of saved) {
    results.push({ index, status: 200, identifier: entity.identifier, entity: toResponseEntity(entity.toObject(), shouldFlat) });
  }
  respond(req, res, results);

  if (blueprint.dispatchers?.[operation]) {
    inChunks(saved, EVENTS_CONCURRENCY, ({ entity, modifiedFields }) =>
      emitEntityEvent(blueprint, operation, entity, modifiedFields && { modifiedFields })
    ).catch(logger.error);
  }
}

export async function createBlueprintEntities(req, res) {
  const blueprint: IBlueprint = req.blueprint;
  const request = readRequest(req, res, CRUDOperation.CREATE, 'items');
  if (!request) return;
  const { permittedScopes, items } = request;

  try {
    const Model = getEntityModel(blueprint);
    const auditItem = getAuditItem(req);
    const results: ItemResult[] = [];
    let prepared: Prepared[] = [];

    await inChunks([...items.entries()], PREPARE_CONCURRENCY, async ([index, body]) => {
      try {
        const entity = new Model({
          tenant: req.headers.tenant,
          blueprint: blueprint.identifier,
          identifier: await createEntityIdentifier(blueprint),
          user: (permittedScopes === true && body?.user) || req.user._id,
          workspace: (permittedScopes === true && body?.workspace) || req.workspace?._id,
          metadata: {},
          auditInfo: { created: auditItem }
        });
        await applyEntityMetadata(blueprint, entity, body);
        await entity.validate();
        prepared.push({ index, entity });
      } catch (err) {
        results.push(failure(index, err));
      }
    });
    prepared.sort((a, b) => a.index - b.index);
    prepared = await rejectMissingRelations(req, blueprint, prepared, results);

    // every accepted item counts against the limitations of the ones after it
    const counts = new Map<string, number>();
    const accepted: Prepared[] = [];
    for (const item of prepared) {
      const limits = getApplicableLimits(req, blueprint, item.entity);
      let reached = limits === true;
      const keys: string[] = [];
      if (limits !== true) {
        for (const { query, max } of limits) {
          const key = JSON.stringify(query);
          if (!counts.has(key)) {
            counts.set(key, await Model.countDocuments(query).lean().exec());
          }
          reached ||= counts.get(key)! >= max;
          keys.push(key);
        }
      }
      if (reached) {
        results.push({ index: item.index, status: 403, message: 'reached limit of allowed entities' });
        continue;
      }
      keys.forEach(key => counts.set(key, counts.get(key)! + 1));
      accepted.push(item);
    }

    const saved = await write(accepted, results, () => Model.insertMany(accepted.map(item => item.entity), { ordered: false }));
    finish(req, res, 'create', saved, results);
  } catch (err) {
    logger.error('failed to create blueprint entities', blueprint.identifier, err);
    res.status(500).json({ message: 'something went wrong with entities creation' }).end();
  }
}

export async function updateBlueprintEntities(req, res) {
  const blueprint: IBlueprint = req.blueprint;
  const request = readRequest(req, res, CRUDOperation.UPDATE, 'items');
  if (!request) return;
  const { permittedScopes, items } = request;

  try {
    const Model = getEntityModel(blueprint);
    const auditItem = getAuditItem(req);
    const results: ItemResult[] = [];
    let prepared: Prepared[] = [];

    const identifiers = items.map(item => item?.identifier).filter(identifier => typeof identifier === 'string');
    const query = getEntityQuery({ blueprint, req, permittedScopes });
    const entities = await Model.find({ ...query, identifier: { $in: identifiers } }).exec();
    // taking an entity out of the map also rejects a second item with the same identifier
    const byIdentifier = new Map(entities.map(entity => [entity.identifier, entity]));

    const found = items.flatMap((body, index) => {
      const entity = byIdentifier.get(body?.identifier);
      if (!entity) {
        results.push({ index, status: 404, identifier: body?.identifier, message: 'entity not found, or listed twice' });
        return [];
      }
      byIdentifier.delete(entity.identifier);
      return [{ index, body, entity }];
    });

    await inChunks(found, PREPARE_CONCURRENCY, async ({ index, body, entity }) => {
      try {
        if (permittedScopes === true) {
          if (body.user) entity.user = body.user;
          if (body.workspace) entity.workspace = body.workspace;
        }
        await applyEntityMetadata(blueprint, entity, body);
        const modifiedFields = blueprint.dispatchers?.update ? entity.modifiedPaths({ includeChildren: true }) : undefined;
        entity.auditInfo ||= { created: { ip: 'Unknown', userAgent: 'Unknown', timestamp: entity.created } };
        entity.auditInfo.updated = auditItem;
        await entity.validate();
        prepared.push({ index, entity, modifiedFields });
      } catch (err) {
        results.push(failure(index, err, entity.identifier));
      }
    });
    prepared.sort((a, b) => a.index - b.index);
    prepared = await rejectMissingRelations(req, blueprint, prepared, results);

    const saved = await write(prepared, results, () => Model.bulkSave(prepared.map(item => item.entity), { ordered: false }));
    finish(req, res, 'update', saved, results);
  } catch (err) {
    logger.error('failed to update blueprint entities', blueprint.identifier, err);
    if (err instanceof ResponseError) {
      res.status(err.status).json({ message: err.responseMessage }).end();
    } else {
      res.status(500).json({ message: 'something went wrong with entities' }).end();
    }
  }
}

export async function removeBlueprintEntities(req, res) {
  const blueprint: IBlueprint = req.blueprint;
  const request = readRequest(req, res, CRUDOperation.DELETE, 'identifiers');
  if (!request) return;
  const { permittedScopes, items } = request;

  try {
    const Model = getEntityModel(blueprint);
    const query = getEntityQuery({ blueprint, req, permittedScopes });
    const identifiers = items.filter(identifier => typeof identifier === 'string');
    const entities = await Model.find({ ...query, identifier: { $in: identifiers } }, 'identifier tenant user workspace')
      .lean()
      .exec();
    const byIdentifier = new Map(entities.map(entity => [entity.identifier, entity]));

    if (entities.length) {
      await Model.deleteMany({ ...query, identifier: { $in: [...byIdentifier.keys()] } }).exec();
    }

    const deleted: any[] = [];
    const results = items.map((identifier, index): ItemResult => {
      const entity = byIdentifier.get(identifier);
      if (!entity) {
        return { index, status: 404, identifier, message: 'entity not found, or listed twice' };
      }
      byIdentifier.delete(identifier);
      deleted.push(entity);
      return { index, status: 200, identifier };
    });
    respond(req, res, results);

    if (blueprint.dispatchers?.delete) {
      inChunks(deleted, EVENTS_CONCURRENCY, entity => emitEntityEvent(blueprint, 'delete', entity)).catch(logger.error);
    }
  } catch (err) {
    logger.error('failed to delete blueprint entities', blueprint.identifier, err);
    if (err instanceof ResponseError) {
      res.status(err.status).json({ message: err.responseMessage }).end();
    } else {
      res.status(500).json({ message: 'something went wrong with entity deletion' }).end();
    }
  }
}
