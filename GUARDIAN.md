# KodeX Guardian

Auto-repair for KodeX. It runs after every push to `main` and about every 30 minutes
(`.github/workflows/kodex-guardian.yml`, `scripts/guardian.mjs`).

## What it repairs by itself

| Damage | Repair |
| --- | --- |
| A page, the Arena, the rules engine, the Worker, card data, rulings, the live list or the newest app build is missing, emptied, cut short or doesn't run | Puts back the last healthy version from Git history |
| A page loads a script, frame or form from an unknown host, or redirects to another site | Same |
| Over 50 rulings deleted in one commit | Same |
| The live site is down, or serves other code than GitHub | Redeploys the Worker, at most once every 2 hours |

Each repair is a normal commit and opens an issue, so you get an email and can undo it.

## What it only reports

* Code, workflows or keys changed on `main` without a pull request. It may be you, so nothing is undone.
* Translation not working (it translates one new sentence every 6 hours to check).
* Anything it could not fix.

## What it can't do

* Spot a harmful change that still works. It reports it only if it skipped a pull request.
* Repair workflow files: GitHub doesn't let it. It reports changes to them.
* Stop someone who holds your GitHub or Cloudflare account. They can switch it off.
* Bring back what is only in Cloudflare: player profiles, Synapse AI's play book, secrets, DNS.
* Change apps already installed on phones.

## If someone broke in

1. **GitHub:** change the password, check two-factor login, sign out other sessions, and delete personal access tokens
   you don't know (also the *KodeX Control* one; make a new one after).
2. **Cloudflare:** change the password, check two-factor login and members, and replace the API tokens.
3. Put the new tokens in the Worker secret `GITHUB_TOKEN` and the GitHub secrets `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID`.
4. Open the commit named in the issue and press **Revert** on its pull request, or ask for help with it.
5. Run **Actions › KodeX Guardian › Run workflow** and check that it is green.

## Good to know

* A new outside host for scripts, frames or forms: add it to `SCRIPT_HOSTS` in `scripts/guardian.mjs` in the same pull
  request. *KodeX Protection* fails on the pull request if you forget.
* Pause it: repository **Settings › Secrets and variables › Actions › Variables**, `KODEX_GUARDIAN` = `off`.
* Try it without changes: run the workflow with *Only report* ticked.
