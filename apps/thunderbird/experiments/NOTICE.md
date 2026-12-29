This part of the code is extracted and modified from the following source:
<https://github.com/thunderbird/webext-experiments/tree/main/calendar>

Modifications consisted in exposing more fields from calendar items and VTODO, 
especially status and due date.

It is compatible for thunderbird versions >= 128.

Fixes taken from the upstream repository since then: calendar observers without
`cal.createAdapter`, and addresses of the modules which depend on the version.

The copy of iCanban is the reference: report the changes made here there, and the
other way round. Differences:
- the window actor of the calendar providers is not registered, as TimeTracker provides
  none, so that both add-ons can be installed;
- `calendars.query({ tasksSupported: true })` also returns the calendars which do not
  tell what they support, such as the local ones.
