# The Evening Catalog

A dashboard for my photo frame: a big soft clock, the weather, the newest
Historically High episode, and a hanging pothos that grows a leaf each day
if you remember to water it. It looks like a 1970s mail-order catalog, and
the sky behind it follows the real time of day and weather.

## How it works

- `site/` is the web page. GitHub publishes it as a free website.
- The page is written for the frame's old browser (from 2015), so it uses
  only plain, old-fashioned code.
- Every 30 minutes GitHub checks the podcast feed and saves the newest
  episodes to `site/data/feeds.json`.
- The weather comes straight from Open-Meteo (free, no account needed).
- The plant's state is saved on the frame itself.

## Changing things

- Podcasts: edit `feeds.config.json`.
- Where the weather is for: it's in the link the frame opens
  (`?lat=..&lon=..`), not in this project, so the town isn't public.
- Other link settings: `&palette=earth` or `&palette=olive` to stop the
  daily colour swap, `&case=lower` for all-lowercase text.

## Credits

Fonts: Fraunces and Tinos, both under the SIL Open Font License
(`site/fonts/OFL.txt`). Weather data by Open-Meteo.com (CC BY 4.0).
Sunrise and sunset maths adapted from suncalc by Vladimir Agafonkin (BSD).
