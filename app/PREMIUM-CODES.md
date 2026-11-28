# KodeX Premium by code

For people who pay for Premium another way than Google Play. The free KodeX app turns into Premium (no ads, every
Premium feature) when a **Premium key** or a **promo code** is redeemed in Settings › *Have a Premium code or key?
Redeem it*. A promo code can also unlock **exclusive skins** (below), with or without Premium. Nothing goes online: keys are checked on the device, and checked again every time the app starts.

## Premium keys (no new build needed)

A key looks like `KX1-040QQ7-A76422-…` (about 120 characters). It is signed with MEIOCG's **private key**; the app
checks it with the **public key** in `app/premium-codes.json`. A key can last a number of days (counted from the day it
was made) or have no end.

* On a computer: `node scripts/kodex_keys.mjs key kodex-premium-private-key.jwk.json --days 365 --note "Juan, GCash"`
* On a phone or any browser: open `scripts/keymaker.html` (a local file, not online), load the private key file, set the
  days, tap *Make keys*.
* Check one: `node scripts/kodex_keys.mjs check KX1-…`
* Stop a key (with the next app update): `node scripts/kodex_keys.mjs revoke KX1-…`, then rebuild.

**Keep the private key file secret and backed up.** It is never in this repository. Anyone who has it can make keys;
if it is lost, `node scripts/kodex_keys.mjs init new-key.jwk.json` makes a new pair, and every key made before stops
working with the next build.

## Promo codes (a new build each time)

A promo code is a word you choose, like `MEIOCG-VIP`. Only a hash of it is built into the app.

* `node scripts/kodex_keys.mjs promo add MEIOCG-VIP --days 30 --until 2027-06-30` (Premium for 30 days after it is
  redeemed; it can be redeemed until 30 June 2027), then rebuild.
* `node scripts/kodex_keys.mjs promo remove MEIOCG-VIP` ends Premium from that code with the next build.

## Exclusive skins (a promo code that unlocks skins)

Exclusive sleeves, Extra Deck sleeves and fields are skins that only a promo code unlocks. They work in the **free
edition too** (in the Arena and in online duels, where the opponent sees them) and in KodeX Premium. Duelist Studio ›
*Look* › **Exclusive skins** shows the unlocked ones (with how long they last), the ones still to unlock, and *Redeem a
code*. The KodeX Premium app has *Redeem a code* in Settings for skin codes.

1. Add the skin (its picture is built into the app; keep it small):
   `node scripts/kodex_keys.mjs skin add gold-dragon gold.jpg --type sleeve --name "Gold Dragon"`
   (`--type sleeve`, `xsleeve` or `field`; `--hidden` keeps it out of *still to unlock*, a surprise). On a phone:
   `scripts/keymaker.html` › *Exclusive skins* shrinks the picture and makes the line for `"skins"`.
2. Give it with a code:
   * Skins **for good**, plus 30 days of Premium: `promo add DRAGON-GOLD --skins gold-dragon --skin-days 0 --days 30`
   * Skins **for a while**, no Premium: `promo add WINTER-LOAN --skins neon-field --skin-days 14 --no-premium`
   * Several skins: `--skins gold-dragon,neon-field`. Without `--skin-days` the skins last as long as the Premium
     (`--days`).
3. Rebuild the app.

The time starts when the code is redeemed; a code counts once on a device. `promo remove CODE` (and a rebuild) also
takes away the skins it unlocked; `skin remove ID` takes that skin away from everyone. `skin list` shows the skins.

## Good to know

* Keys and codes can be shared: one key works on any device it is typed on. Make one key per buyer and revoke the ones
  that are passed around.
* The date is the phone's date.
* Google Play's payment rules: an app on Google Play that unlocks paid digital features must normally sell them with
  Google Play's billing. Unlocking Premium with a key bought elsewhere can go against that policy (keys given away for
  free, such as promotions, are less of a concern). Check the current Payments policy before advertising keys inside
  the app or its store listing.
