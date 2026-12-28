import mongoose, { Document } from 'mongoose'
import {
  IBlueprint as IBlueprintType,
  CRUDOperation,
  EntityIdentifierMechanism,
  PermissionScope
} from '@qelos/global-types'

export type IBlueprint = IBlueprintType & Document

const BlueprintSchema = new mongoose.Schema<IBlueprint>({
  tenant: {
    type: String,
    index: true,
    required: true
  },
  identifier: {
    type: String,
    required: true
  },
  name: {
    type: String,
    required: true
  },
  description: {
    type: String,
  },
  entityIdentifierMechanism: {
    type: String,
    required: true,
    default: () => EntityIdentifierMechanism.OBJECT_ID,
    enum: Object.values(EntityIdentifierMechanism)
  },
  limitations: [{
    scope: {
      type: String,
      required: true,
      enum: Object.values(PermissionScope),
    },
    workspaceLabels: [String],
    roles: [String],
    properties: [{
      type: String,
    }],
    value: {
      type: Number,
      required: true,
    }
  }],
  permissions: [{
    scope: {
      type: String,
      enum: Object.values(PermissionScope)
    },
    operation: {
      type: String,
      enum: Object.values(CRUDOperation)
    },
    guest: {
      type: Boolean,
      default: () => false
    },
    roleBased: [String],
    workspaceRoleBased: [String],
    workspaceLabelsBased: [String],
  }],
  permissionScope: {
    type: String,
    enum: Object.values(PermissionScope)
  },
  properties: mongoose.SchemaTypes.Mixed,
  /**
   * Which physical entities collection holds this blueprint's rows. Read by `getEntityModel()`.
   * Missing means the legacy collection, so existing blueprints need no data migration.
   * Today it is assigned once and never changes, and it is NOT derived from the identifier.
   *
   * FUTURE: tenant admins may request a storage migration (e.g. to a "log", read-heavy,
   * write-heavy, no-index or many-index collection). It would run as an internal background
   * job (dual-write, backfill in batches, verify, then flip this field). Not supported yet.
   */
  storage: {
    collection: String,
    // state per `indexed` property, see entity-indexes.service. System-owned: never taken from a request.
    indexes: mongoose.SchemaTypes.Mixed,
  },
  relations: [{
    key: String,
    target: String
  }],
  updateMapping: mongoose.SchemaTypes.Mixed,
  dispatchers: {
    create: {
      type: Boolean,
      default: () => false
    },
    update: {
      type: Boolean,
      default: () => false
    },
    delete: {
      type: Boolean,
      default: () => false
    },
  },
  bulk: {
    create: {
      type: Boolean,
      default: () => false
    },
    update: {
      type: Boolean,
      default: () => false
    },
    delete: {
      type: Boolean,
      default: () => false
    },
    roles: [String],
  },
  created: {
    type: Date,
    default: Date.now,
  },
  updated: {
    type: Date,
    default: Date.now,
  }
});

BlueprintSchema.index({ tenant: 1, identifier: 1 }, { unique: true });

const Blueprint = mongoose.model<IBlueprint>('Blueprint', BlueprintSchema);

export default Blueprint;
