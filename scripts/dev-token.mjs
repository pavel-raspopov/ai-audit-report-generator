#!/usr/bin/env node
// Mints a development access token for the API.
//
// Reads JWT_SECRET from the environment or from .env, so the token matches what
// the guard verifies. Usage:
//   node scripts/dev-token.mjs            # scope reports:write
//   node scripts/dev-token.mjs reports:x  # another scope, for 401 demos
import { readFileSync } from 'node:fs';
import { JwtService } from '@nestjs/jwt';

function readSecret() {
  if (process.env.JWT_SECRET) {
    return process.env.JWT_SECRET;
  }

  try {
    const match = /^JWT_SECRET=(.*)$/m.exec(readFileSync('.env', 'utf8'));
    if (match?.[1]) {
      return match[1].trim();
    }
  } catch {
    // fall through to the error below
  }

  console.error(
    'JWT_SECRET not found: copy .env.example to .env and set a 32+ character secret.',
  );
  process.exit(1);
}

const scope = process.argv[2] ?? 'reports:write';
const subject = process.argv[3] ?? 'local-demo';

const token = new JwtService({}).sign(
  { sub: subject, scope },
  { secret: readSecret(), expiresIn: '1h' },
);

process.stdout.write(token);
