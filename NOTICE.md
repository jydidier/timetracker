The applications embed these libraries, copied from their npm packages during the
build. `VENDOR.md`, in each built application, gives the exact files and versions:
- Bootstrap (MIT): <https://github.com/twbs/bootstrap>
- Bootstrap Icons (MIT): <https://github.com/twbs/icons>
- write-excel-file (MIT), which includes fflate (MIT):
  <https://gitlab.com/catamphetamine/write-excel-file>, <https://github.com/101arrowz/fflate>
- ical.js (MPL-2.0): <https://github.com/kewisch/ical.js>

Part of the internationalization support was due to the i18n.js script. Its
original source code and repository can be found there:
<https://github.com/erosman/HTML-Internationalization>

The adaptation layer (`packages/adapter`), the platform layers and the build scripts
come from iCanban, by the same author: <https://github.com/jydidier/icanban>

timetracker-android also embeds, as npm packages or native libraries:
- tsdav (MIT): <https://github.com/natelindev/tsdav>
- Capacitor (MIT): <https://github.com/ionic-team/capacitor>
- @capawesome/capacitor-nodejs (MIT), with its build of Node.js for Mobile Apps:
  <https://github.com/capawesome-team/capacitor-plugins>
- @aparajita/capacitor-secure-storage (MIT):
  <https://github.com/aparajita/capacitor-secure-storage>

See also [LICENSE](LICENSE) and [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).
