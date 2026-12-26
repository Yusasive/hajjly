import { INestApplication, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { IS_PUBLIC, ROLES } from '../src/modules/identity';
import { createTestApp } from './helpers';

interface DiscoveredRoute {
  method: string;
  path: string;
  controller: string;
  handler: string;
  isPublic: boolean;
  roles: string[];
}

function collectRoutes(app: INestApplication): DiscoveredRoute[] {
  const routes: DiscoveredRoute[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      if (!metatype) continue;
      const controller = metatype as new (...args: unknown[]) => unknown;
      const proto = controller.prototype as Record<string, unknown>;
      const ctrlPath = String(Reflect.getMetadata(PATH_METADATA, controller) ?? '');
      const ctrlPublic = Reflect.getMetadata(IS_PUBLIC, controller) === true;
      const ctrlRoles = (Reflect.getMetadata(ROLES, controller) as string[] | undefined) ?? [];

      for (const name of Object.getOwnPropertyNames(proto)) {
        const fn = proto[name];
        if (name === 'constructor' || typeof fn !== 'function' || Reflect.getMetadata(PATH_METADATA, fn) === undefined) continue;
        const methodPath = String(Reflect.getMetadata(PATH_METADATA, fn) ?? '');
        const fullPath = [ctrlPath, methodPath]
          .flatMap((p) => p.split('/'))
          .filter(Boolean)
          .join('/');
        const fnPublic = Reflect.getMetadata(IS_PUBLIC, fn) === true;
        const fnRoles = Reflect.getMetadata(ROLES, fn) as string[] | undefined;
        const isPublic = fnPublic || (!fnRoles?.length && ctrlPublic);
        const roles = isPublic ? [] : (fnRoles ?? ctrlRoles);
        const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, fn) as number] ?? 'UNKNOWN';

        routes.push({ method, path: fullPath, controller: controller.name, handler: name, isPublic, roles });
      }
    }
  }
  return routes;
}

/**
 * Architecture principle 8 (deny by default) & S2 RBAC policy matrix:
 * every route must declare @Public() or @Roles()/@AnyRole(), and privileged
 * namespaces must never leak to lower-privilege roles.
 */
describe('route access policy', () => {
  let app: INestApplication;
  let routes: DiscoveredRoute[];

  beforeAll(async () => {
    ({ app } = await createTestApp());
    routes = collectRoutes(app);
  });
  afterAll(() => app.close());

  it('every route declares @Public or @Roles', () => {
    const undeclared = routes
      .filter((r) => !r.isPublic && r.roles.length === 0)
      .map((r) => `${r.method} /${r.path} (${r.controller}.${r.handler})`);
    expect(routes.length).toBeGreaterThan(100);
    expect(undeclared).toEqual([]);
  });

  it('staff/* routes are never public and never accessible to TRAVELLER or OPERATOR', () => {
    const violations = routes
      .filter((r) => r.path.startsWith('staff/') || r.path === 'staff')
      .filter((r) => r.isPublic || r.roles.includes('TRAVELLER') || r.roles.includes('OPERATOR'))
      .map((r) => `${r.method} /${r.path} -> public=${r.isPublic} roles=[${r.roles.join(',')}]`);
    expect(violations).toEqual([]);
  });

  it('operator/* routes are never public and never accessible to TRAVELLER', () => {
    const violations = routes
      .filter((r) => r.path.startsWith('operator/') || r.path === 'operator')
      .filter((r) => r.isPublic || r.roles.includes('TRAVELLER'))
      .map((r) => `${r.method} /${r.path} -> public=${r.isPublic} roles=[${r.roles.join(',')}]`);
    expect(violations).toEqual([]);
  });

  it('admin-only namespaces and sensitive mutations restrict access strictly to ADMIN', () => {
    const strictAdminPrefixes = ['staff/staff-users', 'staff/templates'];
    const adminMutatePrefixes = ['staff/operators', 'staff/reconciliation', 'staff/batches'];
    const violations = routes
      .filter((r) => {
        if (strictAdminPrefixes.some((p) => r.path === p || r.path.startsWith(`${p}/`))) return true;
        if (r.method !== 'GET' && adminMutatePrefixes.some((p) => r.path === p || r.path.startsWith(`${p}/`))) return true;
        return false;
      })
      .filter((r) => r.isPublic || r.roles.length !== 1 || r.roles[0] !== 'ADMIN')
      .map((r) => `${r.method} /${r.path} -> roles=[${r.roles.join(',')}]`);
    expect(violations).toEqual([]);
  });
});
