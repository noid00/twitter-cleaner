# Twitter Cleaner

`Twitter Cleaner` is a Manifest V3 browser extension for reviewing the accounts you follow on X/Twitter and identifying profiles that look inactive, private, suspended, deactivated, or never used.

## What it does

- Loads your exported `following.js` file from an X/Twitter data export
- Visits followed accounts in a background tab
- Classifies each account based on what the profile page shows
- Stores progress locally in the browser so a run can be resumed
- Exports collected results as JSON or CSV

## Current limitations

- It is a local browser automation tool, not a hosted service
- It depends on the current X/Twitter web UI and may break when the site changes
- Results are heuristic and should be reviewed manually before you unfollow anyone
- Rate limiting and partial failures can still happen during larger runs

## Privacy model

- No backend or remote API is used by the extension
- Imported follow lists and scrape results stay in the browser's local extension storage / IndexedDB
- This public repo excludes local browser profiles, exported datasets, reports, and failed scraper prototypes

## Load the extension

1. Open `chrome://extensions`
2. Enable `Developer mode`
3. Click `Load unpacked`
4. Select the `twitter-cleaner-extension` directory from this repo

## Use it

1. Request your X/Twitter data export and download the archive
2. Extract the archive and locate `following.js`
3. Log in to X/Twitter in the same browser profile where the extension is installed
4. Open the extension side panel
5. Load `following.js`
6. Start the scan and wait for the run to complete
7. Export results as JSON or CSV

## Repository layout

```text
twitter-cleaner-extension/
  background/
  content/
  icons/
  lib/
  sidepanel/
```

## Notes

- The extension currently targets Chromium-based browsers that support Manifest V3 side panels
- A license has not been added yet; choose one before publishing publicly if you want others to reuse the code
