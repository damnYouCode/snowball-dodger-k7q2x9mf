# Snowball Dodger: Holiday Edition (standalone)

Updated: Dec 9, 2026 (America/New_York). State: LIVE as of Dec 9, 2026, 5:40 PM ET. Public repo damnyoucode/snowball-dodger-k7q2x9mf, Pages from main / (root).
Live URL: https://damnyoucode.github.io/snowball-dodger-k7q2x9mf/

Verified live: page, game.js, leaderboard.js, leaderboard.css, board.js, names.js, robots.txt, manifest and icons all return 200; title is "Snowball Dodger: Holiday Edition"; headless browser run had no console errors and no outside requests.

## What it is
A web-only holiday spin on Dart Dodger for Len and his son. Santa dodges snowballs from sunrise to midnight on a snowy mountain ledge.
Own git repo, fully self-contained, relative paths only, so it works from the root of its own GitHub Pages repo.
Separate from /workspace/lab (nothing was added there). The regular game, the iOS apps and the scores Worker are untouched.

## Stack / files
Static HTML + canvas, no libraries, no CDNs, no external assets. Everything is drawn in code.
- index.html, game.js (game + all art), leaderboard.js / leaderboard.css / board.js / names.js (silly-name picker, device-only)
- robots.txt (Disallow: /), meta noindex,nofollow, .nojekyll, manifest.webmanifest, icons (generated)

## Decisions
- Villains: the Grinch (green, furry, sly grin, Santa hat) x2 incl. one flying a sleigh; abominable snowman (yeti) x2; Krampus x1. 1st three appear at sunrise, more later.
- Darts -> snowballs; super dart -> giant snowball with a red/green ribbon (red warning glow kept).
- Cityscape -> mountains (2 ridges + pine line), crags instead of buildings, log cabin, snowman, candy-cane lamps.
- Snow: falling flakes all round; snow caps on peaks/crags/pines, ledge shelf and foreground drift all grow with the day clock (progress 0..1).
- Leaderboard: device only. The fetch code was removed from leaderboard.js; list starts empty; own localStorage keys (rooftopHolidayBest, holidayDodger*), so nothing mixes with the real game.
- No Bot names anywhere in the visible text.

## Test
Serve folder (python3 -m http.server) and open /?nosplash=1&auto=1&god=1&t=4 (early) or t=255 (late). Shots in /workspace/lab-holiday-shots/.
Scripts used: /workspace/holiday-build/shots.py, play.py.

## Publish steps (done Dec 9, 2026, after Len's yes)
1. Create a new GitHub repo with a hard-to-guess name (e.g. snowball-dodger-k7q2x9mf), public (free Pages needs public).
2. git remote add origin https://github.com/damnyoucode/<repo>.git ; git push -u origin main
3. Repo Settings > Pages > Deploy from branch main, folder / (root).
4. Link: https://damnyoucode.github.io/<repo>/
Note: robots.txt only works at a domain root, so on a project page the meta noindex is what protects it. The URL is unlisted, not secret.

## Next step
Show Len the live URL. Any further change needs his yes before pushing.
