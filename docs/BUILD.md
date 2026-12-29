# Building

Run `npm install` once at the root. Node.js 24 or later is required.

## Thunderbird

`npm run build:thunderbird` produces `dist/thunderbird` and
`dist/timetracker-thunderbird-<version>.xpi`; the version is the one of the
`package.json` at the root, common to both applications.

To try the working copy:

1. Build it, then open `about:debugging` in Thunderbird.
2. Select **This Thunderbird**.
3. Click **Load Temporary Add-on...** and select `dist/thunderbird/manifest.json`.
4. Open the time tracker from the toolbar button or the **Tools** menu.

The temporary add-on is unloaded when Thunderbird closes. Check **Tools >
Developer Tools > Error Console** if it fails to load.

The sources of `packages/core` and `apps/thunderbird` cannot be loaded directly:
they have to be assembled first.

## Android

Requirements: JDK 21 or later and the Android SDK. The first build downloads the
missing SDK components and the Node.js runtime.

```
export JAVA_HOME=~/android-studio/jbr   # the JDK of Android Studio will do
export ANDROID_HOME=~/Android/Sdk
npm run build:android
```

There is one APK per processor architecture in
`apps/android/android/app/build/outputs/apk/debug/`, about 45 MB each because
of the embedded Node.js. Recent phones need `arm64-v8a`:

```
adb install apps/android/android/app/build/outputs/apk/debug/app-arm64-v8a-debug.apk
```

`npm run open -w timetracker-android` opens the project in Android Studio. After a
change of the pages, `npm run build:android:web && npm run sync -w timetracker-android`
is enough.

Only certificates known to Node.js are accepted: a server with a self-signed
certificate cannot be used over `https`.

### Releasing on GitHub

Android only updates an application with an APK signed by the same key. Create
this key once, outside the repository, and keep a copy of it and of its
password: without them, the application has to be uninstalled before
installing another version, and its accounts entered again.

```
$JAVA_HOME/bin/keytool -genkeypair -keystore ~/timetracker.jks -alias timetracker \
    -keyalg RSA -keysize 4096 -validity 10000
```

Then create `apps/android/android/keystore.properties`, ignored by git:

```
storeFile=/home/me/timetracker.jks
storePassword=...
keyAlias=timetracker
keyPassword=...
```

This file may also be kept outside the repository, under any name. Give its
absolute path in the environment:

```
export ORG_GRADLE_PROJECT_timetrackerKeystore=/home/me/timetracker-keystore.properties
```

or once and for all in `~/.gradle/gradle.properties`:

```
timetrackerKeystore=/home/me/timetracker-keystore.properties
```

When calling Gradle directly, `-PtimetrackerKeystore=<path>` does the same.

For each release:

1. Raise the version in the `package.json` at the root, then run `npm install`.
   Android derives its `versionCode` from it: 0.10.0 gives 1000.
2. Run `npm run release:android`. The files named `-release.apk` in
   `apps/android/android/app/build/outputs/apk/release/` are signed; the name
   ends with `-release-unsigned.apk` when the key was not found.
3. Publish them:

```
gh release create android-v0.10.0 --title "timetracker-android 0.10.0" \
    apps/android/android/app/build/outputs/apk/release/*-release.apk
```

On the phone, download the `arm64-v8a` file and allow the browser to install
applications. A debug APK has another signature: uninstall it first.

The icon is drawn in `packages/core/images/timetracker.svg`; the files
`drawable/ic_launcher_*.xml` contain the same shapes for Android.

## Tests

`npm test` runs the unit tests. The CalDAV tests need a server with at least two
empty task calendars, for instance [Radicale](https://radicale.org):

```
CALDAV_URL=http://localhost:5232/ CALDAV_USER=test CALDAV_PASSWORD=test npm test
```
