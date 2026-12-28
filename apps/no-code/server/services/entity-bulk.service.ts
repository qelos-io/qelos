import { IBlueprint } from '../models/blueprint';
import { IBlueprintEntity } from '../models/blueprint-entity';
import { getEntityModel } from './entity-storage.service';

/**
 * The batched form of `validateEntityRelations`: one query per relation for all the entities.
 * Returns a message for each entity that points at a missing target.
 */
export async function findMissingRelations(
  tenant: string,
  blueprint: IBlueprint,
  entities: IBlueprintEntity[],
  getTargetBlueprint: (tenant: string, identifier: string) => Promise<IBlueprint>,
) {
  const missing = new Map<IBlueprintEntity, string>();

  await Promise.all((blueprint.relations || []).map(async relation => {
    const targets = Array.from(new Set(entities.map(entity => entity.metadata?.[relation.key]).filter(Boolean)));
    if (!targets.length) {
      return;
    }
    const targetBlueprint = await getTargetBlueprint(tenant, relation.target);
    const existing = await getEntityModel(targetBlueprint)
      .find({ tenant, blueprint: relation.target, identifier: { $in: targets } })
      .select('identifier')
      .lean()
      .exec();
    const found = new Set(existing.map(entity => entity.identifier));

    for (const entity of entities) {
      const target = entity.metadata?.[relation.key];
      if (target && !found.has(String(target))) {
        missing.set(entity, `relation target ${relation.target} not found: ${target}`);
      }
    }
  }));

  return missing;
}
