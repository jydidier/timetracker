# TODO

Findings of the audit of 2026-12-29, made on `282e638`, then what is missing to make
TimeTracker a real time tracker. Line numbers refer to that state.

How each finding was established:

- **[tested]**: reproduced, in Thunderbird 153, with the Android pages in Firefox
  against a Radicale server (only the native bridge was replaced), or by a test.
- **[read]**: deduced from the code, not reproduced.

Findings with **(test)** have a failing test marked `todo` in
`packages/core/test/taskmanager.test.js`: remove the mark once they are fixed.
Nothing was tried on an Android device: the APKs were only built.

Until section 1 is done, only use an empty calendar.

## 1. Data loss or wrong data

- [ ] **"New task" after an edit overwrites the task edited before.** [tested]
  The dialog deletes `dataset.id` but reads `dataset.event` (`timetracker.js:117`,
  `:159`).
- [ ] **Every date is one month early.** [tested] (test) `getMonth()` starts from 0
  (`taskmanager.js:231`): 29 December is stored as 29 November. In January the month
  is `00`, an invalid date, and a slice crossing two months may get a wrong
  duration. *Also:* repair the slices already stored, for which `CREATED` tells the
  right month.
- [ ] **Deleting a task which has subtasks destroys its time, then fails.** [tested]
  (test) `deleteTask` is not defined there, and gets a task instead of an identifier
  (`taskmanager.js:135`). The slices are already deleted, the tasks remain.
- [ ] **A running task is forgotten when the page is closed.** [tested] (test)
  `running` is only in memory. The slice stays `IN-PROCESS` for ever, with a null
  duration, or the one of the last periodic update. *Fix:* deduce it from the
  stored status.
- [ ] **Editing a task loses its time and its subtasks until the next reload**, and
  a slice which was running can no longer be stopped. [tested] for the time, [read]
  for the rest. The dialog replaces `timeSlices` and `children` (`timetracker.js:167`).
- [ ] **Editing a task sets its status to `NEEDS-ACTION`** (`timetracker.js:166`): a
  completed task is open again. [read] Only write the changed fields, as
  `taskedit.js` does in iCanban.
- [ ] **A subtask completed or started elsewhere becomes a time slice.** [tested]
  (test) Slices are told apart by their status (`taskmanager.js:215`). A completed
  subtask with only a due date adds 57 years to its parent. Those without `STATUS`,
  as Thunderbird may create them, disappear too. *Fix:* see the data model below.
- [ ] **Dates have no time zone.** [tested] (test) The same slice is read differently
  by a phone and a computer in two time zones, and is wrong by one hour when the
  clocks change. *Fix:* store UTC.

## 2. Security

- [ ] **Titles are inserted as HTML** (`timetracker.js:252`, `:269`). [tested] A task of
  a shared calendar can add any element to the page. The new
  `Content-Security-Policy` stops scripts, not forged content. *Fix:* build the rows
  with `textContent`; DOMPurify is then no longer needed.
- [ ] The titles and descriptions of the tasks are written to the console
  (`taskmanager.js:95`, `timetracker.js:156`, `:162`). [tested]

## 3. Bugs

- [ ] **One identifier which is not a CSS name hides all the next tasks.** [tested]
  `abc@google.com` makes `querySelector` throw (`timetracker.js:267`, `:287`). Keep
  references to the elements instead of searching for them.
- [ ] **Nothing can be created before a calendar is chosen**, and nothing says so.
  [tested] The page shows the tasks of all the calendars, and saving fails with a
  technical message.
- [ ] **A chosen calendar is only used after a reload.** [tested] `saveSettings` neither
  calls `setId` nor refreshes (`timetracker.js:84`).
- [ ] **The Refresh button does nothing.** [tested]
- [ ] **Changes made elsewhere are not shown.** [tested] Nobody listens to the events of
  `CalendarManager`, nor to `update` from `TaskManager`.
- [ ] **A running task shows a start button once the list is redrawn.** [tested] Clicking
  it starts a second slice. The state is read from the class of the button.
- [ ] **A task whose parent is missing is never shown.** [tested] (test) Same for tasks which
  are each other's parent, or have several relations. [read]
- [ ] **Several tasks can run at once, and their times add up.** [tested] (test) Make it a
  choice, with a single timer by default.
- [ ] A task with subtasks cannot be started: it has no start button. [read]
- [ ] Failed writes leave the page and the calendar different: most calls are not awaited
  (`startTask`, `stopTask`, `deleteTask`), and the page changes first. [read]
- [ ] The settings dialog adds a listener each time it opens (`timetracker.js:74`). [read]
- [ ] Missing texts: `alertTask` (empty alert when the title is missing),
  `updateFrequencyPart`, the three paragraphs of the help, whose English title is about
  a Kanban board. [tested]
- [ ] The buttons of the tasks are links without address or label: out of reach of the
  keyboard and unnamed for screen readers. [read]

## 4. Fixed while building the foundations

- [x] The add-on was limited to Thunderbird 145, and its calendar events relied on an
  interface missing from recent versions. The limit is now the one of iCanban, `162.*`;
  TimeTracker itself was only tried on 153.
- [x] The menu entry had no title and did nothing. A container was added at each start of the
  background script. Those named "timetracker" left by 0.5 have to be removed by hand.
- [x] iCanban and TimeTracker used the same internal address and window actor: updating one
  could break the other. Tested together in Thunderbird 153. iCanban would benefit from the
  same change in `ext-calendar-provider.js`.
- [x] DOMPurify had known vulnerabilities, libraries escaped `npm audit`, and the pages had no
  `Content-Security-Policy`. Unneeded permissions are gone.

## 5. Decision to make first: the data model

A slice must be recognised without guessing. Sections 1 and 6 both depend on it.

| | Slices as `VTODO` with a mark | Slices as `VEVENT` |
| --- | --- | --- |
| Shown in | task lists, one more entry per slice | the calendar, where time was spent |
| CalDAV | same list as the tasks | needs a calendar accepting events: many task lists refuse them |
| Work | small, existing data can be converted | larger: the adapter only knows `VTODO` |

**Recommendation:** `VTODO` with `X-TIMETRACKER-TYPE:SLICE`, plus a category so that
iCanban and Thunderbird can filter them out. Writing the slices as events, in a second
calendar, can come later as an option.

- [ ] Decide, then write the format in `docs/ARCHITECTURE.md`.
- [ ] Convert the existing slices: a parent, the title of the parent, `DTSTART` and `DUE`.
- [ ] Hide the slices in iCanban.

## 6. Towards a real time tracker

### Essential

- [ ] **List of the slices of a task, which can be edited, added and deleted.** Forgetting to
  start or stop is the most common mistake: without this, the figures cannot be trusted.
- [ ] **Totals per day and per week**, and today's total always visible. Today a task only
  shows the sum of its whole life. Split the slices at midnight.
- [ ] **The running task always visible**: at the top of the page, badge and title of the
  Thunderbird button, permanent notification on Android with a Stop button.
- [ ] **Report** over a period, by task and category, with a CSV export.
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
- [ ] Browser tests of the page: they would have caught most of sections 1 and 3.
- [ ] Continuous integration: `npm test`, both builds, `npm audit`, Radicale for the CalDAV tests.
- [ ] **Share the code with iCanban** instead of copying it: a package for the adapter, the
  platform layers and the common scripts, before both copies differ.
- [ ] Split `timetracker.js`: state, list, dialogs, and rules which can be tested.
- [ ] Remove the experiments which are not used: `calendarItemAction`, `calendarItemDetails`.
- [ ] `strict_max_version`: try each new version of Thunderbird, then raise it.

## Suggested order

1. The data model (section 5), then section 1: nothing else matters while the data is wrong.
2. Sections 2 and 3, rewriting the list of the tasks at once.
3. Editable slices, daily totals and the running task: the first version worth using daily.
4. A trial on a phone, then reports.
