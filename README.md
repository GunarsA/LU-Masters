# Map Study

A map app for a university study. It runs in the browser and can be installed on a phone.
It shows your position on a map, records a walk on the phone, and can play the walk back.

## Run it

Needs Node.js 22.18 or newer.

    npm install
    npm run dev          # http://localhost:5173
    npm test
    npm run typecheck
    npm run build

Phones only give a web page access to location and compass over HTTPS, so test on a phone with the
deployed version.

## Deploy

Every push to `main` runs the checks and publishes to GitHub Pages
(`.github/workflows/deploy.yml`). In the repository, set **Settings → Pages → Source** to
**GitHub Actions** once. The address follows the repository name; nothing else needs changing.

## Participant walks

1. Tap **New participant walk**, then **Check this phone**, and allow location and motion access.
2. Choose the code and group. Tap **Hand to participant** when they are ready to leave: the time
   starts at once.
3. The phone is now locked to the participant's screen, also after a reload. To get out, hold the top
   left corner for about three seconds and enter the PIN.
4. Participants can stop at any time with **Beigt agrāk**, without the PIN. Such walks are marked
   `endedEarly` in the log.
5. At the end, tap **Eksportēt datus** or use **Saved walks**. Check that the file has arrived before
   the participant leaves. The walk stays on the phone until it is deleted.

The PIN, time limit, distances and what each group sees are in `src/study-config.ts`.

### Checkpoints

`public/data/checkpoints.geojson` holds the places and the point with the id `start`. It can be edited
on geojson.io. Give every place its own `id`, keep them at least 150 m apart, and remove
`"placeholder": true` once they are real. `npm test` checks the file.

To try the app elsewhere, use **Test checkpoints around me** on the New walk page. They are stored only
on that phone. Never commit places near anyone's home.

If location is refused, the app shows the steps for that phone. On an iPhone, location is often off for
Safari as a whole (Settings → Privacy & Security → Location Services → Safari Websites). Links opened
inside other apps may not get location at all, so open the page in Safari.

The researcher view follows the phone's light or dark setting, or the choice in **Tools → Appearance**.
The participant's screen is always light, so that everyone sees the same map.

## Test walks and replay

1. Tap the red button and allow location and motion access.
2. Tap **Decision point** wherever you have a real choice of direction, and **Across the street** at a
   junction on the other side that you would not count as one. Tap one or the other at every junction.
   The arrow at the top of the panel opens the map mode, settings and all sensor data.
3. Tap stop, then export from **Saved walks**. In the first minute, stopping also offers
   **Delete recording**, for when you only wanted a look.
4. On a laptop, open the app and use **Saved walks → Replay an exported file**. Changing a setting
   recalculates the walk immediately.

Keep the app open while walking. A web app gets no location while the screen is locked.
The map needs an internet connection.

## Score the switching

    npm run score -- logs/walk.json
    npm run score -- logs/walk.json --streetRadiusM=30 --trigger=both
    npm run score -- logs/old-walk.json --passedM=12 --lights=logs/traffic_lights.geojson

Settings are listed in `src/engine/settings.ts`. Hits are shown next to the number expected by chance:
a map that is heading-up most of the time gets many hits without being right.

Stops of 5 s or more are listed with the nearest junction and traffic light. A stop within 20 m of a light
is marked as *possibly* waiting; the data cannot tell for certain. Newer walks contain the lights. For
older ones, give a file with `--lights`.

## Decision points

    npm run points                              # study area
    npm run points -- south,west,north,east     # anywhere else

This filters OpenStreetMap data down to street junctions, park path forks and park entrances, and
writes `public/data/decision_points.geojson`. Mapped traffic lights go to `traffic_lights.geojson` next to
it. They are drawn only in the researcher view and never affect when the map rotates. In the app,
**Tools → Load junctions around me** does the same around your position.

## Privacy

Recorded walks stay on the phone until exported. Never commit them: `logs/` and `walk-*.json` are
ignored by git.

Map data © OpenStreetMap contributors. Tiles by OpenFreeMap.
