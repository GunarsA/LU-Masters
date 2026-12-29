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

## Record and replay

1. Tap **Start** and allow location and motion access.
2. Tap **Record a walk**. Tap **Decision point** wherever you have a real choice of direction.
3. Tap **Stop**, then **Menu → Export**.
4. On a laptop, open the app and use **Menu → Replay an exported file**. Changing a setting
   recalculates the walk immediately.

Keep the app open while walking. A web app gets no location while the screen is locked.
The map needs an internet connection.

## Score the switching

    npm run score -- logs/walk.json
    npm run score -- logs/walk.json --streetRadiusM=30 --trigger=both

Settings are listed in `src/engine/settings.ts`.

## Decision points

    npm run points                              # study area
    npm run points -- south,west,north,east     # anywhere else

This filters OpenStreetMap data down to street junctions, park path forks and park entrances, and
writes `public/data/decision_points.geojson`. In the app, **Menu → Load junctions here** does the
same around your position.

## Privacy

Recorded walks stay on the phone until exported. Never commit them: `logs/` and `walk-*.json` are
ignored by git.

Map data © OpenStreetMap contributors. Tiles by OpenFreeMap.
