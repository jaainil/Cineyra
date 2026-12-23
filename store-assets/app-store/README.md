# Cineyra: App Store assets

Built to Apple's [asset best practices](https://developer.apple.com/app-store/asset-best-practices/) and the
screenshot, app preview and creative asset specifications (checked 23 December 2026).

| Where in App Store Connect | File | Size |
| --- | --- | --- |
| iPhone 6.9" screenshots (upload 01 to 07 in order) | `screenshots/iphone-6.9/` | 1320x2868 |
| iPhone 6.3" screenshots | `screenshots/iphone-6.3/` | 1206x2622 |
| iPad 13" screenshots | `screenshots/ipad-13/` | 2064x2752 |
| iPhone app preview | `previews/iphone-preview-886x1920.mp4` | 28 s, 30 fps |
| iPad app preview | `previews/ipad-preview-1200x1600.mp4` | 27.5 s, 30 fps |
| Product page header (image, video) | `creative/product-page-header-3840x1646.*` | 21:9 |
| Search results image | `creative/search-results-3840x2560.png` | 3:2 |
| Search results video | `creative/search-results-2880x1920.mp4` | 3:2 |
| Universal asset, instead of separate header and search images | `creative/universal-5244x2950.png` | 16:9 |
| In-App Event card (image, video) | `in-app-event/event-card-3840x2160.*` | 16:9 |
| In-App Event details (image, video) | `in-app-event/event-details-2160x3840.*` | 9:16 |
| App icon | `icon/icon-1024.png` | 1024x1024 |
| Layers to import into Icon Composer | `icon/layers/` | SVG |

Name, subtitle, keywords and description: [`listing.md`](./listing.md).

## Where the app screens come from

They are the current app source, exported for web and run at iPhone and iPad size against the local demo
backend. Film titles, posters, people and numbers are fictional. The clock and battery are drawn on, and the
iPhone's safe area is applied. The tab bar is the web one, so it is kept out of the iPhone screenshots.

The previews are also recorded from that web export. Guideline 2.3.4 asks for captures of the app itself, so
compare them with the iOS build before submitting, and re-record on a device if anything differs.

## Rebuild

```bash
python3 scripts/store-capture/demo_server.py &
O=http://127.0.0.1:8790
EXPO_NO_DOTENV=1 EXPO_PUBLIC_APP_ORIGIN=$O EXPO_PUBLIC_API_URL=$O EXPO_PUBLIC_NEON_AUTH_URL=$O/fixture-auth EXPO_PUBLIC_SENTRY_DSN= \
  npx expo export --platform web --output-dir .expo/store-capture-web
EXPO_NO_DOTENV=1 npx expo serve .expo/store-capture-web --port 8790 &

for d in iphone ipad android tablet; do node scripts/store-capture/stills.mjs $d; done
for d in iphone ipad; do
  for s in library mood rate profile calendar; do node scripts/store-capture/footage.mjs $d $s .expo/store-frames/$d/$s; done
done
node scripts/store-capture/footage.mjs iphone loop .expo/store-frames/iphone/loop

for j in iphone iphone-medium ipad header search universal event-card event-details play-phone play-tablet-7 play-tablet-10 play-feature; do node scripts/store-art/render.mjs $j; done
for d in iphone ipad; do scripts/store-art/videos.sh preview $d; done
for v in header search event-card event-details; do scripts/store-art/videos.sh loop $v; done
```

Headlines and screen order are at the top of `scripts/store-art/render.mjs`; colours are in `scene.js`.
Needs Google Chrome and ffmpeg.
