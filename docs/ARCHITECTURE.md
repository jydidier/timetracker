# Architecture

```
packages/core        1. core: page, task manager, jCal model, translations
packages/adapter     2. adaptation layer: Thunderbird's calendar API over CalDAV
  src/client            runs in the pages
  src/node              runs in Node.js
apps/thunderbird     3. platform: manifest, calendar experiments, platform.js
apps/android         3. platform: Capacitor project, accounts page, platform.js
scripts              assembles core + platform in dist/
```

`timetracker-thunderbird` uses layers 1 and 3 only: Thunderbird provides the
calendar API. `timetracker-android` uses all of them.

## From the core to the platform

The core is plain JavaScript, without any build step, and knows nothing about
the platform. It imports `../platform/platform.js`, which each application
provides, with these exports:

| Export | Role |
| --- | --- |
| `calendars`, `items` | same methods and events as `messenger.calendar` in the Thunderbird experiments |
| `i18n.getMessage(key)` | translated text |
| `storage.get(key)`, `storage.set(key, value)` | asynchronous preferences |
| `notifyError(error)` | tells the user about a failure |
| `setupPage()` | optional; called before the first display, may fill `#platformActions` and `#platformStatus` |

It is the contract of iCanban, with one addition: `items.create` returns the new
item, or at least its `id`.

## Scripts of the core

| Script | Role |
| --- | --- |
| `timetracker.js` | entry point: list of the tasks, dialogs, timers |
| `taskmanager.js` | tree of the tasks, time slices, elapsed time; no access to the page, tested in `packages/core/test` |
| `calendarmanager.js` | tasks of the chosen calendar, through the platform |
| `jcal.js` | jCal model, same file as in iCanban |
| `licenses.js`, `theme.js`, `toast.js`, `timezone.js`, `i18n.js` | same files as in iCanban |

## How time is stored

Everything is a `VTODO` of the chosen calendar, so that Thunderbird, iCanban and
CalDAV servers can hold it:

- a **task** is a `VTODO` without parent, a **subtask** has a parent and the
  status `NEEDS-ACTION`;
- a **time slice** has a parent and any other status: `IN-PROCESS` while it runs,
  then `COMPLETED`. It lasts from `DTSTART` to `DUE`.

The parent is in `RELATED-TO`, and in `X-ICANBAN-PARENT` as in iCanban. The time of
a task is the sum of its slices and of those of its subtasks.

Telling slices from subtasks by their status is fragile: see [TODO.md](../TODO.md).

## timetracker-android

```
board.html ── platform.js ── adapter/client ══ Capawesome bridge ══ adapter/node ── CalDAV
                   └── Android Keystore (accounts)
```

This part is the one of iCanban: messages over the bridge without any network port,
encrypted accounts, limited waiting times, conflicts found with the `ETag`. Its
[architecture](https://github.com/jydidier/icanban/blob/main/docs/ARCHITECTURE.md#icanban-android)
describes it.

## Code shared with iCanban

`packages/adapter`, the platform layers, `scripts` and the files listed above were
copied from iCanban `a67b121`. A fix made in one repository has to be carried over
to the other.
