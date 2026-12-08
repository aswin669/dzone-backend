import { execSync } from 'child_process';
import path from 'path';

import dotenv from 'dotenv';

export default async function globalSetup() {
  dotenv.config({ path: path.resolve(process.cwd(), '.env.test') });
  execSync('pnpm exec prisma db push --skip-generate', {
    stdio: 'inherit',
    env: process.env,
  });
}
