/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/* Runs in the Node.js runtime embedded in the application. */
import { app, channel } from 'bridge';
import { serve } from '@timetracker/adapter/node';

process.on('unhandledRejection', error => console.error(error));

app.on('pause', pauseLock => pauseLock.release());

serve(channel);
