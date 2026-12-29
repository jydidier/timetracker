/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Produces dist/android, the web folder embedded in the application by Capacitor. */
import { cp, mkdir, readdir } from 'node:fs/promises';
import { build } from 'esbuild';
import { assembleCore, readJson, root, writeJson } from './lib.js';

const source = `${root}/apps/android`;
const destination = `${root}/dist/android`;

await assembleCore(destination, { licenses: await readdir(`${source}/licenses`) });
await cp(`${source}/pages`, destination, { recursive: true });
await cp(`${source}/licenses`, destination, { recursive: true });

// texts specific to this application complete those of the core
for (const locale of await readdir(`${source}/_locales`)) {
    const target = `${destination}/_locales/${locale}/messages.json`;
    await writeJson(target, {
        ...await readJson(target),
        ...await readJson(`${source}/_locales/${locale}/messages.json`)
    });
}

// the pages remain plain files: only what imports npm packages is bundled
await build({
    entryPoints: { 'platform/platform': `${source}/src/platform.js`, 'accounts/accounts': `${source}/src/accounts.js` },
    outdir: destination,
    bundle: true,
    format: 'esm',
    target: 'chrome111',
    logLevel: 'info'
});

// Node.js project started by the Capawesome plugin
await mkdir(`${destination}/nodejs`);
await build({
    entryPoints: [`${source}/node/main.js`],
    outfile: `${destination}/nodejs/index.js`,
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    external: ['bridge'],
    logLevel: 'info'
});
await writeJson(`${destination}/nodejs/package.json`, {
    name: 'timetracker-node', version: '1.0.0', private: true, main: 'index.js'
});
