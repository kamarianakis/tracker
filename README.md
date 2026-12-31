# Tracker

A web app for your anime, TV series and movies on Simkl. It installs on iPhone and Mac, works offline, and needs no server or Docker.

- **Anime, TV series, Movies**: a tab for each. Anime seasons that Simkl lists separately are grouped into one show, with a bar per season showing how much you've seen. Filter by status (watching, plan to watch, on hold, completed, dropped) in each tab. Anime films are under Anime, as on Simkl.
- **Episodes**: picture, title, date and summary for each one. Tap the circle to mark it watched; the change goes to Simkl.
- **Movies**: mark one watched today straight from the library, or open it to pick the day you saw it or correct the date.
- **Remove from library**: in the My status menu, clears a title's status, history and rating on Simkl.
- **Simkl ratings**: the average rating is shown on every poster, refreshed daily.
- **Ratings**: give each season or movie 1 to 10 stars. Tap the same star again to remove the rating.
- **Specials**: left out of whole-show marking and progress by default. Change it in Settings.
- **Esc** goes back to the list you were in from any page.
- **Discover**: choose anime, TV series or movies, then get picks based on your ratings, what's trending on Simkl, and a ready-made prompt for Claude.

## 1. Get a Simkl client ID (once)

1. Open [Simkl's developer settings](https://simkl.com/settings/developer/) and create an app.
2. Choose the type **TV, devices & command line**. The type can't be changed later.
3. Copy the client ID. Paste it into the app on first launch, or put it in `js/config.js` so you don't have to type it on each device. It is public, so it's safe to commit. The app never needs a client secret.

## 2. Try it on your Mac

```bash
npm start
```

Then open <http://localhost:8787>.

## 3. Put it online for your iPhone

An iPhone can only install it from an `https` address. Any static host works; there is no build step. With GitHub Pages: push this folder to a repository, then choose **Settings → Pages → Deploy from a branch → main, / (root)**. On GitHub's free plan the repository has to be public. Your library and sign-in are never part of the code.

## 4. Install

- **iPhone**: open the address in Safari, then Share → **Add to Home Screen**. Sign in from the installed app, because it doesn't share data with Safari.
- **Mac**: in Safari, File → **Add to Dock**. In Chrome, use the install icon in the address bar.

## Good to know

- It syncs when you open it or return to it after 15 minutes. Tap the sync button for an immediate sync.
- Changes made offline are kept and sent when you're back online.
- Your sign-in and library stay on the device. Artwork loads through wsrv.nl, the image proxy Simkl recommends.

## Development

Plain JavaScript modules with no dependencies. `npm test` checks the data logic. If you add a file under `js/`, list it in `sw.js` too.
