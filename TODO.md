# TODO

Findings of the audit of 2026-12-29, made on `282e638`, then what is missing to make
TimeTracker a real time tracker. Line numbers refer to that state.

How each finding was established:

- **[tested]**: reproduced, in Thunderbird 153, with the Android pages in Firefox
  against a Radicale server (only the native bridge was replaced), or by a test.
- **[read]**: deduced from the code, not reproduced.

Findings with **(test)** are covered by `packages/core/test`. Checked items have been
fixed, in version 0.7.0; their line numbers no longer apply.
Nothing was tried on an Android device: the APKs were only built.

## 1. Data loss or wrong data

- [x] **"New task" after an edit overwrites the task edited before.** [tested]
  The dialog deletes `dataset.id` but reads `dataset.event` (`timetracker.js:117`,
  `:159`).
- [x] **Every date is one month early.** [tested] (test) `getMonth()` starts from 0
  (`taskmanager.js:231`): 29 December is stored as 29 November. In January the month
  is `00`, an invalid date, and a slice crossing two months may get a wrong
  duration. The slices already stored are repaired: see `docs/ARCHITECTURE.md`. `CREATED`
  is not enough, as Thunderbird invents it when it was not stored.
- [x] **Deleting a task which has subtasks destroys its time, then fails.** [tested]
  (test) `deleteTask` is not defined there, and gets a task instead of an identifier
  (`taskmanager.js:135`). The slices are already deleted, the tasks remain.
- [x] **A running task is forgotten when the page is closed.** [tested] (test)
  `running` is only in memory. The slice stays `IN-PROCESS` for ever, with a null
  duration, or the one of the last periodic update. *Fix:* deduce it from the
  stored status.
- [x] **Editing a task loses its time and its subtasks until the next reload**, and
  a slice which was running can no longer be stopped. [tested] for the time, [read]
  for the rest. The dialog replaces `timeSlices` and `children` (`timetracker.js:167`).
- [x] **Editing a task sets its status to `NEEDS-ACTION`** (`timetracker.js:166`): a
  completed task is open again. [read] Only write the changed fields, as
  `taskedit.js` does in iCanban.
- [x] **A subtask completed or started elsewhere becomes a time slice.** [tested]
  (test) Slices are told apart by their status (`taskmanager.js:215`). A completed
  subtask with only a due date adds 57 years to its parent. Those without `STATUS`,
  as Thunderbird may create them, disappear too. *Fix:* see the data model below.
- [x] **Dates have no time zone.** [tested] (test) The same slice is read differently
  by a phone and a computer in two time zones, and is wrong by one hour when the
  clocks change. *Fix:* store UTC.

## 2. Security

- [x] **Titles are inserted as HTML** (`timetracker.js:252`, `:269`). [tested] A task of
  a shared calendar can add any element to the page. The new
  `Content-Security-Policy` stops scripts, not forged content. *Fix:* build the rows
  with `textContent`; DOMPurify is then no longer needed.
- [x] The titles and descriptions of the tasks are written to the console
  (`taskmanager.js:95`, `timetracker.js:156`, `:162`). [tested]

## 3. Bugs

- [x] **One identifier which is not a CSS name hides all the next tasks.** [tested]
  `abc@google.com` makes `querySelector` throw (`timetracker.js:267`, `:287`). Keep
  references to the elements instead of searching for them.
- [x] **Nothing can be created before a calendar is chosen**, and nothing says so.
  [tested] The page shows the tasks of all the calendars, and saving fails with a
  technical message.
- [x] **A chosen calendar is only used after a reload.** [tested] `saveSettings` neither
  calls `setId` nor refreshes (`timetracker.js:84`).
- [x] **The Refresh button does nothing.** [tested]
- [x] **Changes made elsewhere are not shown.** [tested] Nobody listens to the events of
  `CalendarManager`, nor to `update` from `TaskManager`.
- [x] **A running task shows a start button once the list is redrawn.** [tested] Clicking
  it starts a second slice. The state is read from the class of the button.
- [x] **A task whose parent is missing is never shown.** [tested] (test) Same for tasks which
  are each other's parent, or have several relations. [read]
- [x] **Several tasks can run at once, and their times add up.** [tested] (test) Make it a
  choice, with a single timer by default.
- [x] A task with subtasks cannot be started: it has no start button. [read]
- [x] Failed writes leave the page and the calendar different: most calls are not awaited
  (`startTask`, `stopTask`, `deleteTask`), and the page changes first. [read]
- [x] The settings dialog adds a listener each time it opens (`timetracker.js:74`). [read]
- [x] Missing texts: `alertTask` (empty alert when the title is missing),
  `updateFrequencyPart`, the three paragraphs of the help, whose English title is about
  a Kanban board. [tested]
- [x] The buttons of the tasks are links without address or label: out of reach of the
  keyboard and unnamed for screen readers. [read]
- [x] **No local calendar was offered when only those managing tasks were asked for**: they do
  not tell what they support. [tested] iCanban has the same bug, in
  `ext-calendar-calendars.js`.

Found meanwhile:

- [ ] A slice whose task was deleted by another application is counted nowhere and not shown.
- [ ] While a server does not answer, each periodic save shows an error.

## 4. Fixed while building the foundations

- [x] The add-on was limited to Thunderbird 145, and its calendar events relied on an
  interface missing from recent versions. The limit is now the one of iCanban, `162.*`;
  TimeTracker itself was only tried on 153.
- [x] The menu entry had no title and did nothing. A container was added at each start of the
  background script. Those named "timetracker" left by 0.5 have to be removed by hand.
- [x] iCanban and TimeTracker used the same internal address and window actor: updating one
  could break the other. Tested together in Thunderbird 153. iCanban would benefit from the
  same change in `ext-calendar-provider.js`.
- [x] DOMPurify had known vulnerabilities (it is no longer used), libraries escaped `npm audit`, and the pages had no
  `Content-Security-Policy`. Unneeded permissions are gone.

- [x] Zimbra drops `DTSTART` when a task has no `DUE`, as the running slices of 0.7 and 0.8.0
  did: their time stayed at zero. Fixed in 0.8.1; the starts already lost can only be entered again by hand.

## 5. The data model

A slice must be recognised without guessing. The first solution was chosen.

| | Slices as `VTODO` with a mark | Slices as `VEVENT` |
| --- | --- | --- |
| Shown in | task lists, one more entry per slice | the calendar, where time was spent |
| CalDAV | same list as the tasks | needs a calendar accepting events: many task lists refuse them |
| Work | small, existing data can be converted | larger: the adapter only knows `VTODO` |

`VTODO` with `X-TIMETRACKER-TYPE:SLICE`, plus a category so that iCanban and
Thunderbird can filter them out. Writing the slices as events, in a second
calendar, can come later as an option.

- [x] Decide, then write the format in `docs/ARCHITECTURE.md`.
- [x] Convert the existing slices, when the user asks for it.
- [ ] Hide the slices in iCanban.

## 6. Towards a real time tracker

### Essential

- [x] **List of the slices of a task, which can be edited, added and deleted** (0.11.0). Forgetting to
  start or stop is the most common mistake: without this, the figures cannot be trusted.
- [x] **Totals per day, week, month and year**, for each task and for all of them,
  with the current ones one click away (0.9.2).
  The time is split at midnight.
- [x] Merge the slices of a task and day when it is stopped (0.9.0).
- [ ] **The running task always visible**: at the top of the page, badge and title of the
  Thunderbird button, permanent notification on Android with a Stop button. Since 0.8.0, its
  row shows the time since its start, next to its total.
- [x] **Report** as an Excel file: tasks, days and periods of work (0.10.0).
- [ ] Choose the dates of the report, and group it by category.
- [ ] **Forgotten timer**: beyond a chosen duration, or after the computer was asleep, ask
  whether to keep, cut or drop the time (`browser.idle` in Thunderbird).

### Useful

- [ ] Mark a task as done, hide the completed ones, search and sort. Restart a recent task in
  one click.
- [ ] Estimated duration (`ESTIMATED-DURATION`, RFC 9073) against time spent.
- [ ] A note on a slice, and a billable mark.
- [ ] Several calendars at once, one per customer for instance.
- [ ] Rounding in the reports only, never in the stored data.
- [ ] Start a timer from a message or a task of Thunderbird, or from a card of iCanban.
- [ ] Android: widget or quick settings tile. A timer started on the phone should be stopped from
  the computer: UTC dates and the stored state are enough.
- [ ] Android without network: keep the starts and stops, and send them later. A tracker which
  refuses to start in a train is of little use.

### Later

- [ ] Pomodoro mode, goals per week, charts.
- [ ] Import from and export to other trackers.

## 7. Tests and maintenance

- [ ] **Try the application on a device**: start of Node.js, secure storage, system bars, timer
  after a long time in the background.
- [ ] Browser tests of the page: they would have caught most of sections 1 and 3. Only the
  rules are tested automatically.
- [ ] Continuous integration: `npm test`, both builds, `npm audit`, Radicale for the CalDAV tests.
- [ ] **Share the code with iCanban** instead of copying it: a package for the adapter, the
  platform layers and the common scripts, before both copies differ.
- [x] Split `timetracker.js`: state, list, dialogs, and rules which can be tested.
- [ ] Remove the experiments which are not used: `calendarItemAction`, `calendarItemDetails`.
- [ ] `strict_max_version`: try each new version of Thunderbird, then raise it.

## Suggested order

1. Editable slices, daily totals and the running task: the first version worth using daily.
2. A trial on a phone.
3. Reports, then the forgotten timer.
