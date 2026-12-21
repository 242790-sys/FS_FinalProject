import { readFileSync } from 'fs';
import { join } from 'path';
import { envValidationSchema } from './config/env.validation';

/** Checks on the Render Blueprint (render.yaml at the repository root). */
const blueprint = readFileSync(
  join(__dirname, '..', '..', 'render.yaml'),
  'utf8',
);

/** Each service's text block, by name. */
function services(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const block of blueprint.split(/\n {2}- type: /).slice(1)) {
    const name = /\n {4}name: (\S+)/.exec(block)?.[1];
    if (name) out[name] = block;
  }
  return out;
}

/** envVars entries of a service: key plus the lines under it. */
function envVars(block: string): { key: string; body: string }[] {
  return block
    .split(/\n {6}- key: /)
    .slice(1)
    .map((part) => {
      const [key, ...rest] = part.split('\n');
      return { key: key.trim(), body: rest.join('\n') };
    });
}

const SECRETS = [
  'DATABASE_URL',
  'DATABASE_CA_CERT',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'SUPABASE_SECRET_KEY',
  'AI_SERVICE_TOKEN',
  'GROQ_API_KEY',
];

describe('Render Blueprint', () => {
  const all = services();

  it('describes the API and AI services on the free plan', () => {
    expect(Object.keys(all).sort()).toEqual(['sonder-ai', 'sonder-api']);
    for (const block of Object.values(all)) {
      expect(block).toMatch(/\n {4}plan: free\n/);
      // Deploys only when started by hand: nothing goes live by accident.
      expect(block).toMatch(/\n {4}autoDeployTrigger: off\n/);
    }
  });

  it('never holds a secret value', () => {
    for (const block of Object.values(all)) {
      for (const { key, body } of envVars(block)) {
        if (SECRETS.includes(key)) {
          expect(`${key}:${body}`).toMatch(
            /sync: false|generateValue: true|fromService:/,
          );
          expect(body).not.toMatch(/\bvalue:/);
        }
      }
    }
  });

  it('gives the API only settings it knows, and checks the bare liveness route', () => {
    const api = all['sonder-api'];
    expect(api).toContain('healthCheckPath: /api/v1/health/live');
    const known = Object.keys(
      (envValidationSchema.describe() as { keys: Record<string, unknown> })
        .keys,
    );
    const runtimeOnly = ['NODE_VERSION', 'NODE_OPTIONS'];
    for (const { key } of envVars(api)) {
      if (!runtimeOnly.includes(key)) expect(known).toContain(key);
    }
  });

  it('shares one AI token between both services', () => {
    expect(all['sonder-ai']).toMatch(
      /key: AI_SERVICE_TOKEN\n {8}generateValue: true/,
    );
    expect(all['sonder-api']).toMatch(
      /key: AI_SERVICE_TOKEN\n {8}fromService:\n {10}type: web\n {10}name: sonder-ai\n {10}envVarKey: AI_SERVICE_TOKEN/,
    );
  });

  it('trains the AI model on the bundled sample corpus, not the licensed dataset', () => {
    expect(all['sonder-ai']).toContain(
      'python training/train.py --data data/sample',
    );
    expect(all['sonder-ai']).not.toContain('data/bbc');
  });
});
