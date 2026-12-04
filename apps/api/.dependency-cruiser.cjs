/**
 * Architecture rules from Hajjly_Architecture.md Section 5.3, enforced in CI.
 * Run: pnpm --filter @hajjly/api lint
 */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular dependencies hide unclear ownership.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'platform-is-independent',
      severity: 'error',
      comment: 'Platform (audit, outbox, prisma, config, http) must not depend on domain modules or provider adapters.',
      from: { path: '^src/platform/' },
      to: { path: '^src/(modules|integrations|worker|health)/' },
    },
    {
      name: 'integrations-know-no-domain',
      severity: 'error',
      comment: 'Provider adapters implement interfaces; they never call domain modules.',
      from: { path: '^src/integrations/' },
      to: { path: '^src/(modules|worker)/' },
    },
    {
      name: 'context-boundary',
      severity: 'error',
      comment: 'A context may only use another context through its public index.ts.',
      from: { path: '^src/modules/([^/]+)/' },
      to: { path: '^src/modules/', pathNot: ['^src/modules/$1/', '^src/modules/[^/]+/index\\.ts$'] },
    },
    {
      name: 'outsiders-use-public-api',
      severity: 'error',
      comment: 'Code outside a context (app module, worker, health) uses its index.ts only.',
      from: { pathNot: '^src/modules/' },
      to: { path: '^src/modules/[^/]+/', pathNot: '^src/modules/[^/]+/index\\.ts$' },
    },
    {
      name: 'provider-sdks-only-in-integrations',
      severity: 'error',
      comment: 'Only src/integrations may import provider SDKs (Architecture principle: providers can be replaced).',
      from: { pathNot: '^src/integrations/' },
      to: { dependencyTypes: ['npm', 'npm-dev'], path: 'node_modules/(nodemailer|@aws-sdk|paystack|flutterwave|termii|twilio)' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '\\.spec\\.ts$' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'require', 'node', 'default'] },
  },
};
