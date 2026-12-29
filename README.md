<img src="packages/core/images/timetracker.svg" alt="" width="96"/>

# TimeTracker

TimeTracker records the time spent on iCalendar tasks (`VTODO`). This repository
holds the two applications and what they share:

| Application | Tasks come from | Output |
| --- | --- | --- |
| [timetracker-thunderbird](apps/thunderbird) | a calendar of Thunderbird | XPI add-on |
| [timetracker-android](apps/android) | one or several CalDAV accounts | APK |

It replaces the `timetracker-thunderbird` repository, whose history is part of
this one, and is organised like [iCanban](https://github.com/jydidier/icanban).

> **Not ready for daily use.** Known bugs write wrong dates and can overwrite or
> delete tasks. Try it on an empty calendar only, and see [TODO.md](TODO.md).

## Quick start

Node.js 24 or later is required.

```
npm install
npm test
npm run build:thunderbird   # dist/timetracker-thunderbird-<version>.xpi
npm run build:android       # APKs, see docs/BUILD.md for the requirements
```

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the three layers and their contracts
- [docs/BUILD.md](docs/BUILD.md): building, trying and testing
- [TODO.md](TODO.md): audit and suggested improvements

## License

[MPL-2.0](LICENSE). See [NOTICE.md](NOTICE.md) for third-party components.
