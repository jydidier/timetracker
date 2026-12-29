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
| `saveFile(name, blob)` | lets the user save a generated file |
| `setupPage()` | optional; called before the first display, may fill `#platformActions` and `#platformStatus` |

It is the contract of iCanban, with two additions: `saveFile`, and `items.create` returns
the new item, or at least its `id`.

## Scripts of the core

| Script | Role |
| --- | --- |
| `timetracker.js` | entry point: settings, refresh, notices above the list |
| `tasklist.js`, `report.js`, `taskdialog.js`, `timesdialog.js`, `settingsdialog.js`, `licenses.js` | list, totals and dialogs |
| `page.js` | what they share: elements, durations, clock |
| `taskmanager.js` | tree of the tasks and operations on them; no access to the page |
| `slices.js` | rules of the time slices: format, duration, repair of the former ones |
| `excel.js`, `workbook.js` | Excel report: button, and contents of the sheets |
| `periods.js` | days, weeks, months and years |
| `calendarmanager.js` | tasks of the chosen calendar, through the platform |
| `jcal.js` | jCal model, same file as in iCanban |
| `theme.js`, `licenses.js`, `toast.js`, `timezone.js`, `i18n.js` | same files as in iCanban |

## How time is stored

Everything is a `VTODO` of the chosen calendar, so that Thunderbird, iCanban and
CalDAV servers can hold it:

- a **task** is an ordinary `VTODO`; a **subtask** has a parent;
- a **time slice** is a `VTODO` with `X-TIMETRACKER-TYPE:SLICE` and a parent, the task
  it was spent on. It lasts from `DTSTART` to `DUE`, in UTC. It is running as long as its
  status is `IN-PROCESS`, then `COMPLETED`.

A running slice has the `DUE` last saved for the other applications (see the settings), or
one second after its start: its duration is computed from its start. Zimbra drops the
`DTSTART` of a task without `DUE`, so both are always written, and `X-TIMETRACKER-START`
holds a copy of the start, used when `DTSTART` is missing. The category `timetracker` lets the
other applications filter the slices out.

The parent is in `RELATED-TO`, and in `X-ICANBAN-PARENT` as in iCanban. The time of a task
is the sum of its slices and of those of its subtasks.

### Merged slices

When a task is stopped, its ended slices which started the same day are merged into one,
to keep the calendar small. `DTSTART` and `DUE` are then the ends of the whole, and
`X-TIMETRACKER-PERIODS` holds each period of work: `start/end/start/end...`, in UTC. The
breaks are not counted, and nothing is lost. If the ends of the slice no longer match these
periods, another application changed them: the slice then lasts from `DTSTART` to `DUE`.

The merged slice is written first, then the others are deleted. If that is interrupted, a
period found twice in a task is counted once, and the next merge finishes. Slices with a
description, hence edited by someone, are left alone.

**The versions before 0.9 do not know `X-TIMETRACKER-PERIODS`** and count the breaks of the
merged slices: all the devices have to be updated.

### Slices of the versions up to 0.6

They had no mark, no time zone, and the number of the previous month. `slices.js`
recognises them (a parent, `IN-PROCESS` or `COMPLETED`, two dates without time zone, and
the title of the task or a start which is not a round minute) and shows them repaired. The
calendar is only modified when the user asks for the conversion.

Thunderbird had replaced the dates which do not exist: December 31st, stored as
`11-31`, became `12-01`, as for January 1st. The creation date decides when it is known;
otherwise the slice may be a few days late, with its right duration. Slices which were
never stopped end at the last saved time.

## Changes

`taskmanager.js` runs one operation at a time and writes the calendar first: the page
shows what is stored. Each change starts from the latest version of the task and only
writes the fields concerned. If the user edits a field which was changed elsewhere
meanwhile, a question is asked.

What comes from a calendar is only inserted in the page as text.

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
