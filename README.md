# The Long Train

Every member is a carriage with their own profile picture. Visitors draw the rails, the whole crew rides them.
Static site: plain HTML/CSS/JS, no build step, no server, no X API.

## Run it locally

```sh
python3 -m http.server 8765
# open http://localhost:8765
```

(Opening `index.html` directly from the file system will not work: browsers block loading the CSV that way.)

## Daily update (about 2 minutes)

1. Open `data/members.csv` in Excel, Numbers or Google Sheets.
2. Add one row per new person:

   | handle | name | joined | quote | avatar | hidden |
   |---|---|---|---|---|---|
   | crispysquid | Eli | 2026-12-12 | shipped it at 3am | | |

   - `handle`: required, with or without `@`.
   - `name`: display name. Empty uses the handle.
   - `joined`: `YYYY-MM-DD`. Sets carriage order; newer than 3 days gets a NEW flag.
   - `quote`: optional line they say on the train (max 80 characters).
   - `avatar`: leave **empty** to use `avatars/<handle>.jpg`. Or a file name (`eli.png`), a full image URL, or `none`.
   - `hidden`: `yes` hides someone without deleting their row.
3. Save their profile picture as `avatars/<handle>.jpg` (lowercase handle, e.g. `avatars/crispysquid.jpg`).
   On X: open their profile, open the profile picture, right-click it, choose "Save image as". Square, at least 200×200 px.
4. Export/save as CSV (comma-separated, UTF-8) back to `data/members.csv`.
5. Upload the changed files to your host (e.g. commit and push to GitHub). The site updates on the next page load.

Missing picture? The carriage shows the person's initials until the file is there. Nothing breaks.

Before you add real people: delete the fictional rows from `data/members.csv` (keep the header line).

## Consent

Only add people who asked to board (DM or reply). To remove someone, delete their row and their picture,
or set `hidden` to `yes`. Joining never requires a follow or a repost.

## Settings

`js/config.js`: site name, your handle (`hostHandle`), optional `joinUrl` (link to the post people reply to),
the "How to board" text, physics and scoring.

## Free hosting

Any static host works:

- **GitHub Pages**: push this folder to a repo, then Settings, Pages, deploy from branch `main`, folder `/`.
- **Cloudflare Pages** or **Netlify**: connect the repo (no build command, output folder `/`), or drag the folder into their upload page.

## Files

```
index.html          page + UI
css/style.css       look
js/config.js        settings you edit
js/members.js       CSV/JSON loading, photos, initials
js/world.js         ground, gaps, signs
js/train.js         train physics, crashes, pile-ups
js/render.js        drawing
js/main.js          game loop, input, autopilot, share ticket
data/members.csv    the people
avatars/            profile pictures (<handle>.jpg)
tools/              fake-data generator, phone preview
```

## Follower Export extension (personal use)

`extension/` is a small Chrome extension that exports a followers/following list you have open on x.com.
No limit, no account, nothing sent anywhere: it reads what X shows while it scrolls and keeps it in your browser.

Install once:
1. Open `chrome://extensions` and switch on **Developer mode** (top right).
2. Click **Load unpacked** and choose the `extension` folder.

Use:
1. Open `https://x.com/<you>/followers` and keep the tab visible.
2. Click the extension icon, then **Start scrolling**. It stops by itself at the end of the list (or press Stop).
   Re-running continues where it left off; people already collected are skipped.
3. Export:
   - **Full spreadsheet**: handle, name, bio, avatar URL, verified, follows_you.
   - **Website file**: same columns as `data/members.csv`.
   - **Pictures**: saves `<handle>.jpg` for each person into `Downloads/follower-export/avatars/`,
     ready to copy into the site's `avatars/` folder.

Pacing (built in): one scroll every 1.4 to 2.8 s, a 45 to 90 s break every 250 people, and a stop after
1,500 new people per run. If X shows "Something went wrong" / "Retry", it stops by itself: wait 15+ minutes.
After updating the extension files, click the reload icon on its card in `chrome://extensions` and reload the X tab.

Note: a follower list is not consent. Use it to see who's around and to invite people;
only put people on the public train who said yes.

## Using an exported follower CSV

1. Export with the extension (**Website file**, or **Full spreadsheet**; both work).
2. Rename the file to `members.csv` and replace `data/members.csv` with it.
3. Reload the site. That's it: no picture downloads needed.

Pictures are tried in this order: the `avatar` link in the CSV, then `avatars/<handle>.jpg`,
then a lookup by handle (`avatarLookup` in `js/config.js`, the free unavatar.io service).
So a CSV with only a `handle` column also shows real profile pictures. People with no picture show initials.

Daily update: on the followers page, press **Check for new followers** (it stops as soon as it reaches
people it already has), then export **Website file** again and replace `data/members.csv`.

Your real `data/members.csv` and `avatars/` are in `.gitignore`, so they never go to GitHub.
A fresh copy of the code with no `data/members.csv` shows the made-up riders from `data/members.example.csv`.

## Who unfollowed

Do a **Full scan** on `x.com/<you>/followers` (for example once at the end of the day). When it reaches the end of the
list, anyone who was saved before but is missing now is listed in the popup under "unfollowed since your last full scan".
Those people are left out of the **Website file**, so they drop off the train at your next upload.
Press "Got it, clear the list" to dismiss them. If they follow again, they come back as new.

Safety: if a scan sees fewer than 80% of the people already saved (X didn't load the whole list), nobody is flagged
and the popup tells you to run the Full scan again. This only runs on the plain Followers list, never on Verified Followers.
**Check for new followers** is quick but does not detect unfollows.
