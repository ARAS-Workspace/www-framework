#!/usr/bin/env node
/**
 * Generate a self-signed TLS certificate for local development.
 *
 * The certificate names the host of the site (src/local/site.json), the same
 * host without www, and localhost, so the development server can be opened at
 * any of them.
 *
 * Usage: node tools/scripts/generate_development_certificate.js
 * Output: certs/cert.pem, certs/key.pem
 */

import { execFileSync } from 'child_process';
import { existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { readSite, siteHost } from './lib/site.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PROJECT_ROOT = join(__dirname, '..', '..');
const CERTS_DIR = join(PROJECT_ROOT, 'certs');

const log = {
  info: (msg) => console.log(`\x1b[36m[CERT]\x1b[0m ${msg}`),
  success: (msg) => console.log(`\x1b[32m[CERT]\x1b[0m ${msg}`),
  error: (msg) => console.error(`\x1b[31m[CERT]\x1b[0m ${msg}`),
};

function main() {
  try {
    log.info('Generating development SSL certificates...');

    if (!existsSync(CERTS_DIR)) {
      mkdirSync(CERTS_DIR, { recursive: true });
      log.info('Created certs/ directory');
    }

    const certPath = join(CERTS_DIR, 'cert.pem');
    const keyPath = join(CERTS_DIR, 'key.pem');

    const { host, name } = siteHost(readSite(PROJECT_ROOT));
    const names = [...new Set([host, name, 'localhost'])].map((named) => `DNS:${named}`);
    const request = [
      ['req', '-x509'],
      ['-newkey', 'rsa:2048'],
      ['-keyout', keyPath],
      ['-out', certPath],
      ['-days', '730'],
      ['-nodes'],
      ['-subj', `/CN=${host}/O=${name}`],
      ['-addext', `subjectAltName=${[...names, 'IP:127.0.0.1'].join(',')}`],
    ].flat();

    log.info(`Generating certificate for ${host} with OpenSSL...`);
    execFileSync('openssl', request, { cwd: PROJECT_ROOT, stdio: 'pipe' });

    log.success('Certificate generated successfully!');
    log.info(`  - ${certPath}`);
    log.info(`  - ${keyPath}`);
    log.info('');
    log.info('To trust this certificate on macOS:');
    log.info(
      `  sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain ${certPath}`
    );
  } catch (error) {
    log.error(`Failed to generate certificate: ${error.message}`);
    process.exit(1);
  }
}

main();
