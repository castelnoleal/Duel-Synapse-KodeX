# KodeX Control

**KodeX Control** publishes these to every KodeX at once (the web version, the Android app and the iPhone app), with
no app update:

* **Announcements.** They show in Help, and the glowing help button shows how many are new. Each one can have:
  * a picture;
  * a button link;
  * a pin;
  * a phone notification.
* **Ads for the free edition.** Each ad can show in up to three places:
  * the ad strip on the web and iPhone, where no ad network fills it;
  * the top of Help;
  * a card that opens once a day, in every free edition including Android.
* **Promo codes.** A code unlocks KodeX Premium, exclusive skins, or both, for a number of days or for good. It can
  also turn off a code built into the app.
* **Exclusive skins.** Sleeves, Extra Deck sleeves and fields that only a promo code unlocks.
* **Premium keys.** Make signed keys, or turn a key off.

Open it at **https://kodex.meiocg.org/control/**. It is one page, `control/index.html`.

## Make it an app with instApped

In instApped (create.instapped.com), make an app from the URL `https://kodex.meiocg.org/control/`, named *KodeX
Control*, with the KodeX icon (`app/icons/kodex-512.png`). Built from the URL, the app always opens the latest version
of the tool.

You can also add it to a phone's Home Screen from the browser.

## Connect it (once per device)

1. On GitHub, open **Settings › Developer settings › Personal access tokens › Fine-grained tokens › Generate new
   token** (or https://github.com/settings/personal-access-tokens/new).
2. Name it *KodeX Control* and choose when it expires.
3. Under **Repository access**, choose **Only select repositories** › `castelnoleal/Duel-Synapse-KodeX`.
4. Under **Repository permissions**, set **Contents: Read and write**. Leave everything else off.
5. Paste the token into KodeX Control and tap **Connect**.

The token stays on that device. Anyone holding it can change the live list, so use it only on your own phone or
computer. If a device is lost, revoke the token on GitHub.

## How a change reaches the apps

1. **Publish** makes one commit to `main` with `live/kodex-live.json` and any new pictures (`live/media/`,
   `live/skins/`).
2. GitHub Pages serves them at `https://kodex.meiocg.org/live/…`. KodeX Control waits until the site shows the change,
   usually within a minute or two.
3. Every KodeX reads the live list when it opens, every 10 minutes while it is open, and when it comes back to the
   screen. If the site is unreachable it falls back to raw.githubusercontent.com.
4. KodeX keeps the last copy on the device, so it still works offline. A code that came from the live list is never
   taken away while the list can't load; it is only taken away once the list loads without it.

What KodeX reads is `app/src/0975-kx-v82-late.js` (module *live-and-decks*):

* `kxCodes()` in `0950` merges the live promos, skins, `drop` and `revoked` with the built-in
  `app/premium-codes.json`.
* `kxNews()` gives the announcements.
* `kxLiveAds(place)` gives the ads.

## Security

* Only a fingerprint (SHA-256) of each promo code is published, never the code itself. KodeX Control remembers the
  codes you made on that device, so you can copy them later.
* The Premium private key is only loaded into KodeX Control when you make keys. It is never uploaded. *Remember it on
  this device* keeps it in that browser's storage, so only use that option on a device you alone use.
* Live skin pictures must be JPEG, PNG, WebP or GIF of at most 350 KB. KodeX Control shrinks them for you.

## The live list (`live/kodex-live.json`)

```json
{
  "v": 1, "rev": 7, "updated": "2026-12-01T09:30:00Z",
  "news": [{ "id": "n-…", "title": "…", "body": "…", "date": "2026-12-01", "img": "https://kodex.meiocg.org/live/media/…",
             "url": "https://…", "cta": "Read more", "pin": true, "push": true, "who": "free|premium",
             "where": ["web", "android", "ios"], "start": "…", "end": "…" }],
  "ads": [{ "id": "a-…", "title": "…", "text": "…", "img": "…", "url": "…", "action": "premium|redeem", "cta": "Join",
            "strip": false, "help": false, "pop": true, "where": [], "start": "…", "end": "…" }],
  "promos": [{ "h": "<sha256 of kodex-promo|CODE>", "days": 30, "premium": false, "skins": ["gold-dragon"], "skinDays": 0,
               "until": "2027-01-31", "note": "…" }],
  "skins": [{ "id": "gold-dragon", "type": "sleeve|xsleeve|field", "name": "Gold Dragon", "img": "https://kodex.meiocg.org/live/skins/…", "hidden": true }],
  "drop": ["<hash of a built-in promo to turn off>"],
  "revoked": ["<8-letter key id>"]
}
```

* `strip` and `help` are on unless set to `false`.
* `who` is everyone unless set.
* `where` is every platform unless set.
* `rev` goes up by one with each Publish. KodeX Control uses it to warn you when another device published in the
  meantime.
