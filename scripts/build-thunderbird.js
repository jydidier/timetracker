/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Produces dist/thunderbird (loadable as a temporary add-on) and the XPI. */
import { cp, readFile, readdir, writeFile } from 'node:fs/promises';
import { relative, sep } from 'node:path';
import { zipSync } from 'fflate';
import { assembleCore, getVersion, readJson, root, writeJson } from './lib.js';

const source = `${root}/apps/thunderbird`;
const destination = `${root}/dist/thunderbird`;

await assembleCore(destination, { libraries: { 'ical.js': { 'dist/ical.min.js': 'ical.min.js' } } });
for (const entry of ['manifest.json', 'experiments', 'platform', 'scripts']) {
    await cp(`${source}/${entry}`, `${destination}/${entry}`, { recursive: true });
}

const version = await getVersion();
const manifest = await readJson(`${destination}/manifest.json`);
await writeJson(`${destination}/manifest.json`, { ...manifest, version });

const files = {};
for (const entry of (await readdir(destination, { recursive: true, withFileTypes: true }))) {
    if (!entry.isFile()) continue;
    const path = `${entry.parentPath}/${entry.name}`;
    files[relative(destination, path).split(sep).join('/')] = await readFile(path);
}
const archive = `${root}/dist/timetracker-thunderbird-${version}.xpi`;
await writeFile(archive, zipSync(files, { level: 9 }));
console.log(`${relative(root, archive)}: ${Object.keys(files).length} files`);
