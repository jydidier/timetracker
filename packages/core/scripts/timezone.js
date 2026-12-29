/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

/*
 * The pages only know UTC and the time of the device. This converts the dates of
 * tasks which use another time zone, for the platforms which receive some.
 */

export const DATE_PROPERTIES = new Set(['dtstart', 'due', 'completed', 'created', 'last-modified', 'dtstamp']);

const getProperty = (component, name) => component[1].find(property => property[0] === name);

/** ICAL is the ical.js library, which each platform loads its own way. */
export const createZoneConverter = (ICAL) => {
    const zones = new Map(); // definition -> ICAL.Timezone

    const getZone = (calendar, tzid) => {
        const definition = calendar[2].find(component =>
            component[0] === 'vtimezone' && getProperty(component, 'tzid')?.[3] === tzid);
        if (!definition) return null;
        const key = JSON.stringify(definition);
        if (!zones.has(key)) zones.set(key, new ICAL.Timezone(new ICAL.Component(JSON.parse(key))));
        return zones.get(key);
    };

    /* value of a date, in UTC if it had a time zone */
    const toUtc = (calendar, [, parameters, type, value]) => {
        if (type !== 'date-time' || !parameters.tzid || value.endsWith('Z')) return value;
        const zone = getZone(calendar, parameters.tzid);
        if (!zone) return value;
        const time = ICAL.Time.fromDateTimeString(value);
        time.zone = zone;
        return new Date(time.toUnixTime() * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
    };

    return {
        toUtc,

        /** Property (jCal) for the pages; calendar holds the time zones. */
        toPage(calendar, property) {
            if (!DATE_PROPERTIES.has(property[0])) return property;
            const value = toUtc(calendar, property);
            if (value === property[3]) return property;
            const { tzid, ...parameters } = property[1];
            return [property[0], parameters, property[2], value];
        },

        /** Property coming from the pages: a date which was not edited keeps its time zone. */
        fromPage(calendar, storedTodo, property) {
            if (!DATE_PROPERTIES.has(property[0])) return property;
            const stored = getProperty(storedTodo, property[0]);
            return stored && toUtc(calendar, stored) === property[3] ? structuredClone(stored) : property;
        }
    };
};
