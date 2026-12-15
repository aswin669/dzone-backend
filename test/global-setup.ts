import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import dotenv from 'dotenv';

/**
 * Objects `db push` cannot create because the Prisma schema does not
 * describe them (sequences). Taken from the migrations themselves so the
 * test database cannot drift from production.
 */
function migrationOnlyStatements(): string {
  const dir = path.resolve(process.cwd(), 'prisma/migrations');
  return fs
    .readdirSync(dir)
    .filter((name) => fs.existsSync(path.join(dir, name, 'migration.sql')))
    .flatMap((name) =>
      fs
        .readFileSync(path.join(dir, name, 'migration.sql'), 'utf8')
        .split('\n')
        .filter((line) => /^CREATE SEQUENCE IF NOT EXISTS /.test(line)),
    )
    .join('\n');
}

export default async function globalSetup() {
  dotenv.config({ path: path.resolve(process.cwd(), '.env.test') });
  execSync('pnpm exec prisma db push --skip-generate', {
    stdio: 'inherit',
    env: process.env,
  });

  const sql = migrationOnlyStatements();
  if (sql) {
    execSync('pnpm exec prisma db execute --stdin --schema prisma/schema.prisma', {
      input: sql,
      stdio: ['pipe', 'inherit', 'inherit'],
      env: process.env,
    });
  }
}
