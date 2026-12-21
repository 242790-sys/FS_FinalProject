import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { Role } from '../../common/enums/role.enum';
import { hashPassword } from '../../common/security/password';
import { buildDataSourceOptions } from '../data-source-options';
import { loadEnv, requireEnv } from '../load-env';
import { checkAdminInput } from './admin-rules';

/**
 * Creates the first and only administrator of an empty Sonder database (production).
 * Reads ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD from the environment, never from
 * arguments, so the password does not land in shell history. Refuses when any
 * administrator exists already: it never changes an existing account.
 *
 * Usage: npm run admin:create   (DATABASE_URL must point at the target database)
 */
export async function createAdmin(
  dataSource: DataSource,
  env: NodeJS.ProcessEnv,
): Promise<string> {
  const input = {
    name: env.ADMIN_NAME?.trim() ?? '',
    email: env.ADMIN_EMAIL?.trim() ?? '',
    password: env.ADMIN_PASSWORD ?? '',
  };
  const problems = checkAdminInput(input);
  if (problems.length) throw new Error(problems.join(' '));

  const passwordHash = await hashPassword(input.password);
  return dataSource.transaction(async (manager) => {
    // Serialise concurrent runs, then check: one administrator, and a new address.
    await manager.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
    const admins: unknown[] = await manager.query(
      'SELECT 1 FROM users WHERE role = $1 LIMIT 1',
      [Role.ADMIN],
    );
    if (admins.length) {
      throw new Error('An administrator already exists. Nothing was changed.');
    }
    const taken: unknown[] = await manager.query(
      'SELECT 1 FROM users WHERE email = $1',
      [input.email],
    );
    if (taken.length) {
      throw new Error(
        'That email already has an account. Nothing was changed.',
      );
    }
    const rows: { id: string }[] = await manager.query(
      `INSERT INTO users (name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, true) RETURNING id`,
      [input.name, input.email, passwordHash, Role.ADMIN],
    );
    return rows[0].id;
  });
}

async function main(): Promise<void> {
  loadEnv();
  const dataSource = new DataSource(
    buildDataSourceOptions(requireEnv('DATABASE_URL')),
  );
  await dataSource.initialize();
  try {
    await createAdmin(dataSource, process.env);
    console.log(
      `Administrator created for ${process.env.ADMIN_EMAIL?.trim()}.`,
    );
  } finally {
    await dataSource.destroy();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(
      'Could not create the administrator:',
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  });
}
