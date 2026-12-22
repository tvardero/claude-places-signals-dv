# DV Community Map

Unofficial community map for Derail Valley: a static web app that draws the tracks, speed signs, grades, signals and points of interest on a canvas. This fork adds signal logic built from the track geometry and names.

## Rules

The rules the logic follows (settings, track categories, signal circuits, signal placement, map and routing) are in the [wiki](https://github.com/tvardero/claude-places-signals-dv/wiki). The pages are kept in `docs/wiki/` and copied to the wiki on every push to main. When a rule changes in the code, update the matching page there.

## Running

No build step. Serve the folder with any static server, for example `python3 -m http.server`, and open `index.html`. ES modules do not load from `file://`.

## Contribution notes

Please avoid using AI to generate code for pull requests. It makes it much more difficult to maintain and slows maintenance of features to a crawl. This project was built by hand with a specific architecture. AI may make functional code, but not sensible code.

