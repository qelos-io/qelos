import { callPublicNoCodeService } from "./no-code-service";

export function createBlueprintEntityForUser(tenant: string, user: string, blueprintIdentifier: string, payload: any, scopeToCurrentUser?: boolean) {
  return callPublicNoCodeService(`/api/blueprints/${blueprintIdentifier}/entities`, {tenant, user, scopeToCurrentUser}, {data: payload, method: 'POST'});
}

export function updateBlueprintEntityForUser(tenant: string, user: string, blueprintIdentifier: string, payload: any, scopeToCurrentUser?: boolean) {
  return callPublicNoCodeService(`/api/blueprints/${blueprintIdentifier}/entities/${payload.identifier}`, {tenant, user, scopeToCurrentUser}, {data: payload, method: 'PUT'});
}

export function deleteBlueprintEntityForUser(tenant: string, user: string, blueprintIdentifier: string, entityId: string, scopeToCurrentUser?: boolean) {
    return callPublicNoCodeService(`/api/blueprints/${blueprintIdentifier}/entities/${entityId}`, {tenant, user, scopeToCurrentUser}, {method: 'DELETE'});
}

export function getBlueprintEntityForUser(tenant: string, user: string, blueprintIdentifier: string, entityId: string, scopeToCurrentUser?: boolean) {
    return callPublicNoCodeService(`/api/blueprints/${blueprintIdentifier}/entities/${entityId}`, {tenant, user, scopeToCurrentUser}, {method: 'GET'});
}

export function getBlueprintEntitiesForUser(tenant: string, user: string, blueprintIdentifier: string, query: any, scopeToCurrentUser?: boolean) {
    const queryString = Object.entries(query).map(([key, value]) => `${key}=${value}`).join('&');
    return callPublicNoCodeService(`/api/blueprints/${blueprintIdentifier}/entities?${queryString}`, {tenant, user, scopeToCurrentUser}, {method: 'GET'});
}
