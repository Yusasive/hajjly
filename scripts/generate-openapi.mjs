#!/usr/bin/env node
/**
 * Generates a deterministic OpenAPI 3.1.0 specification from NestJS controllers
 * in apps/api/src without needing a running database or Redis instance.
 *
 * Usage:
 *   node scripts/generate-openapi.mjs          # writes docs/openapi.json
 *   node scripts/generate-openapi.mjs --check  # verifies docs/openapi.json is up to date
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = process.cwd();
const API_SRC = path.join(ROOT, 'apps/api/src');
const OUT_FILE = path.join(ROOT, 'docs/openapi.json');
const CHECK_MODE = process.argv.includes('--check');

const HTTP_DECORATORS = new Set(['Get', 'Post', 'Put', 'Patch', 'Delete']);
const ALL_ROLES = ['TRAVELLER', 'OPERATOR', 'AGENT', 'ADMIN'];

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (entry.name.endsWith('.controller.ts')) files.push(full);
  }
  return files;
}

function getDecorators(node) {
  return ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : [];
}

function getDecoratorInfo(dec) {
  if (ts.isCallExpression(dec.expression) && ts.isIdentifier(dec.expression.expression)) {
    return { name: dec.expression.expression.text, args: dec.expression.arguments };
  }
  if (ts.isIdentifier(dec.expression)) {
    return { name: dec.expression.text, args: [] };
  }
  return null;
}

function stringLiteral(expr) {
  if (!expr) return undefined;
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
  return undefined;
}

function extractRoles(decorators) {
  let isPublic = false;
  let roles = null;
  for (const dec of decorators) {
    const info = getDecoratorInfo(dec);
    if (!info) continue;
    if (info.name === 'Public') {
      isPublic = true;
    } else if (info.name === 'AnyRole') {
      roles = [...ALL_ROLES];
    } else if (info.name === 'Roles') {
      const parsed = info.args.map(stringLiteral).filter(Boolean);
      if (parsed.length > 0) roles = parsed;
    }
  }
  return { isPublic, roles };
}

function extractHttpCode(decorators) {
  for (const dec of decorators) {
    const info = getDecoratorInfo(dec);
    if (!info || info.name !== 'HttpCode' || !info.args[0]) continue;
    const arg = info.args[0];
    if (ts.isNumericLiteral(arg)) return Number(arg.text);
    const text = arg.getText();
    if (text.endsWith('.OK')) return 200;
    if (text.endsWith('.CREATED')) return 201;
    if (text.endsWith('.ACCEPTED')) return 202;
    if (text.endsWith('.NO_CONTENT')) return 204;
  }
  return null;
}

function extractLeadingJsDoc(node, sourceFile) {
  const ranges = ts.getLeadingCommentRanges(sourceFile.text, node.pos) ?? [];
  for (let i = ranges.length - 1; i >= 0; i--) {
    const raw = sourceFile.text.slice(ranges[i].pos, ranges[i].end);
    if (raw.startsWith('/**')) {
      return raw
        .replace(/^\/\*\*/, '')
        .replace(/\*\/$/, '')
        .split('\n')
        .map((line) => line.replace(/^\s*\*\s?/, '').trim())
        .filter(Boolean)
        .join(' ');
    }
  }
  return undefined;
}

function contextTagFromFile(filePath) {
  const rel = path.relative(API_SRC, filePath).replaceAll(path.sep, '/');
  const match = rel.match(/^modules\/([^/]+)\//);
  if (match) {
    const name = match[1];
    return name.charAt(0).toUpperCase() + name.slice(1);
  }
  if (rel.startsWith('health/')) return 'Health';
  return 'Platform';
}

function normalizePath(controllerPath, methodPath) {
  const parts = ['api', 'v1', controllerPath, methodPath]
    .filter((p) => p !== undefined && p !== null && p !== '')
    .flatMap((p) => p.split('/'))
    .filter(Boolean);

  const openApiSegments = parts.map((seg) => (seg.startsWith(':') ? `{${seg.slice(1)}}` : seg));
  return '/' + openApiSegments.join('/');
}

function extractParameters(method, openApiPath) {
  const params = [];
  const pathParamNames = [...openApiPath.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
  const uuidParams = new Set();
  let hasBody = false;
  let hasQuery = false;

  for (const param of method.parameters) {
    const paramText = param.getText();
    for (const dec of getDecorators(param)) {
      const info = getDecoratorInfo(dec);
      if (!info) continue;
      if (info.name === 'Param') {
        const name = stringLiteral(info.args[0]);
        if (name && paramText.includes('ParseUUIDPipe')) uuidParams.add(name);
      } else if (info.name === 'Body') {
        hasBody = true;
      } else if (info.name === 'Query') {
        hasQuery = true;
      }
    }
  }

  for (const name of pathParamNames) {
    params.push({
      name,
      in: 'path',
      required: true,
      schema: uuidParams.has(name) ? { type: 'string', format: 'uuid' } : { type: 'string' },
    });
  }

  return { params, hasBody, hasQuery };
}

function generateSpec() {
  const controllerFiles = walk(API_SRC).sort();
  const paths = {};
  const tagSet = new Set();
  let routeCount = 0;

  for (const file of controllerFiles) {
    const src = fs.readFileSync(file, 'utf8');
    const sourceFile = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true);
    const tag = contextTagFromFile(file);

    ts.forEachChild(sourceFile, (node) => {
      if (!ts.isClassDeclaration(node)) return;
      const classDecs = getDecorators(node);
      const ctrlDec = classDecs.map(getDecoratorInfo).find((d) => d?.name === 'Controller');
      if (!ctrlDec) return;

      const controllerPath = stringLiteral(ctrlDec.args[0]) ?? '';
      const controllerName = node.name?.text ?? 'UnknownController';
      const classAuth = extractRoles(classDecs);
      tagSet.add(tag);

      for (const member of node.members) {
        if (!ts.isMethodDeclaration(member)) continue;
        const memberDecs = getDecorators(member);
        const httpDec = memberDecs.map(getDecoratorInfo).find((d) => d && HTTP_DECORATORS.has(d.name));
        if (!httpDec) continue;

        const httpMethod = httpDec.name.toLowerCase();
        const methodPath = stringLiteral(httpDec.args[0]) ?? '';
        const openApiPath = normalizePath(controllerPath, methodPath);
        const methodName = ts.isIdentifier(member.name) ? member.name.text : member.name.getText();
        const methodAuth = extractRoles(memberDecs);
        const isPublic = methodAuth.isPublic || (!methodAuth.roles && classAuth.isPublic);
        const roles = isPublic ? [] : (methodAuth.roles ?? classAuth.roles ?? []);
        const summary = extractLeadingJsDoc(member, sourceFile) ?? `${controllerName}.${methodName}`;
        const explicitCode = extractHttpCode(memberDecs);
        const successCode = String(explicitCode ?? (httpMethod === 'post' ? 201 : 200));
        const { params, hasBody, hasQuery } = extractParameters(member, openApiPath);

        const operation = {
          operationId: `${controllerName}_${methodName}`,
          tags: [tag],
          summary,
          ...(isPublic ? { security: [] } : { security: [{ cookieAuth: [] }], 'x-roles': roles }),
          ...(params.length > 0 ? { parameters: params } : {}),
          ...(hasBody
            ? {
                requestBody: {
                  required: true,
                  content: { 'application/json': { schema: { type: 'object' } } },
                },
              }
            : {}),
          ...(hasQuery ? { 'x-has-query-params': true } : {}),
          responses: {
            [successCode]: { description: successCode === '204' ? 'No Content' : 'Success' },
            '400': { $ref: '#/components/responses/BadRequest' },
            ...(!isPublic
              ? {
                  '401': { $ref: '#/components/responses/Unauthorized' },
                  '403': { $ref: '#/components/responses/Forbidden' },
                }
              : {}),
            '429': { $ref: '#/components/responses/TooManyRequests' },
          },
        };

        if (!paths[openApiPath]) paths[openApiPath] = {};
        paths[openApiPath][httpMethod] = operation;
        routeCount++;
      }
    });
  }

  const sortedPaths = {};
  for (const key of Object.keys(paths).sort()) {
    const methods = {};
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      if (paths[key][m]) methods[m] = paths[key][m];
    }
    sortedPaths[key] = methods;
  }

  return {
    spec: {
      openapi: '3.1.0',
      info: {
        title: 'Hajjly API',
        version: '0.1.0',
        description:
          'Hajjly digital Hajj & Umrah agent platform REST API. Generated deterministically from NestJS controllers in apps/api/src.',
      },
      servers: [
        { url: 'http://localhost:4000', description: 'Local development' },
        { url: 'https://api.staging.hajjly.com', description: 'Staging' },
        { url: 'https://api.hajjly.com', description: 'Production' },
      ],
      tags: [...tagSet].sort().map((name) => ({ name })),
      components: {
        securitySchemes: {
          cookieAuth: {
            type: 'apiKey',
            in: 'cookie',
            name: 'hajjly_access',
            description: 'HttpOnly JWT access cookie paired with x-csrf-token header on mutating requests.',
          },
        },
        schemas: {
          ApiError: {
            type: 'object',
            required: ['error'],
            properties: {
              error: {
                type: 'object',
                required: ['code', 'message', 'requestId'],
                properties: {
                  code: { type: 'string' },
                  message: { type: 'string' },
                  requestId: { type: 'string' },
                  details: { type: 'object', additionalProperties: true },
                },
              },
            },
          },
        },
        responses: {
          BadRequest: {
            description: 'Validation or request error',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } },
          },
          Unauthorized: {
            description: 'Authentication required or session expired',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } },
          },
          Forbidden: {
            description: 'Authenticated user lacks required role or resource ownership',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } },
          },
          TooManyRequests: {
            description: 'Rate limit or account lockout triggered',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } },
          },
        },
      },
      paths: sortedPaths,
    },
    routeCount,
    controllerCount: controllerFiles.length,
  };
}

const { spec, routeCount, controllerCount } = generateSpec();
const serialized = JSON.stringify(spec, null, 2) + '\n';

if (CHECK_MODE) {
  if (!fs.existsSync(OUT_FILE)) {
    console.error(`openapi-check: ${path.relative(ROOT, OUT_FILE)} does not exist. Run: pnpm openapi:generate`);
    process.exit(1);
  }
  const existing = fs.readFileSync(OUT_FILE, 'utf8');
  if (existing !== serialized) {
    console.error(`openapi-check: ${path.relative(ROOT, OUT_FILE)} is out of date with NestJS controllers. Run: pnpm openapi:generate`);
    process.exit(1);
  }
  console.log(`openapi-check: OK (${routeCount} routes across ${controllerCount} controllers match docs/openapi.json)`);
} else {
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, serialized, 'utf8');
  console.log(`openapi-generate: wrote ${path.relative(ROOT, OUT_FILE)} (${routeCount} routes across ${controllerCount} controllers)`);
}
