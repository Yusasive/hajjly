import { INestApplication, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { IS_PUBLIC, ROLES } from '../src/modules/identity';
import { createTestApp } from './helpers';

/**
 * Architecture principle 8 (deny by default): every route must say who may call
 * it, with @Public() or @Roles()/@AnyRole(). A new route without either fails CI.
 */
describe('route access policy', () => {
  let app: INestApplication;
  beforeAll(async () => ({ app } = await createTestApp()));
  afterAll(() => app.close());

  it('every route declares @Public or @Roles', () => {
    const undeclared: string[] = [];
    let routes = 0;
    for (const module of app.get(ModulesContainer).values()) {
      for (const { metatype } of module.controllers.values()) {
        if (!metatype) continue;
        const controller = metatype as new (...args: unknown[]) => unknown;
        const proto = controller.prototype as Record<string, unknown>;
        for (const name of Object.getOwnPropertyNames(proto)) {
          const handler = proto[name];
          if (name === 'constructor' || typeof handler !== 'function' || Reflect.getMetadata(PATH_METADATA, handler) === undefined) continue;
          routes++;
          const declared = [handler, controller].some((t) => Reflect.getMetadata(IS_PUBLIC, t) === true || (Reflect.getMetadata(ROLES, t)?.length ?? 0) > 0);
          if (!declared) {
            const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
            undeclared.push(`${method} ${Reflect.getMetadata(PATH_METADATA, controller)}/${Reflect.getMetadata(PATH_METADATA, handler)} (${controller.name}.${name})`);
          }
        }
      }
    }
    expect(routes).toBeGreaterThan(30);
    expect(undeclared).toEqual([]);
  });
});
