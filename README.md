# glass.timul

A new calming sensory game every day, played with your hands through your webcam. Best with headphones.

## How it works

- **Daily game.** Each day has one themed game with a small goal, like "Pop 150 bubbles" or "Unearth 3 gems". Finishing it plays a celebration, adds to your streak, shows how your time compares with everyone else who played that day, and gives you a shareable result line.
- **Two tabs on the home screen:** *Today* (today's game, your streak, best streak, days finished, sound controls and free play) and *Past Games* (the archive).
- **Idea Box (third tab).** Anyone can suggest a brand-new game with a name and a short description (up to 1,000 characters), a colour and an optional name or nickname for the credits (shown only on a chosen game, never in the public list). **Every new or edited idea waits for the owner's approval** (Manage → Waiting for approval) before anyone else sees it or it can be drawn. **One new idea per person per day**; glass.timul+ members can drop up to 5. (People are told apart by a random id their browser keeps, and glass.timul+ is a client-side flag until there are real accounts, so this stops casual spam, not a determined person.)
  - **Your ideas:** edit until midnight US Eastern on the day you made it; delete any time until it's drawn.
  - **Public or private:** public ideas appear under "Everyone's ideas" where anyone can 👍 them (one like per browser). Private ideas still go in the draw.
  - **The draw:** every day one idea is drawn, and the chosen idea leaves the box. **If the box is empty, Claude invents a brand-new game**, told to avoid all 15 built-in game types and every recent game, so no two days are the same kind of game (set `INVENT_ON_EMPTY=0` to show a built-in game instead). In Manage, **Invent a game** gives any day without its own game a new invented one. Every idea locked in before the draw day gets one ticket, plus one per like. The first time you open a drawn day, an animated reveal shows the draw.
  - **The idea is actually built:** `api/build.js` sends the drawn idea to Claude (Opus 5.5), which writes that game from scratch against a small contract (`setup`/`update`/`draw`, hands, sounds, progress). It plays as that day's game, credited to its author, and stays playable in Past Games. A daily Vercel cron (`vercel.json`, 00:05 US Eastern) draws and builds the day's idea so it's usually ready before anyone opens the app; otherwise the first visitor triggers the build (a minute or two). If a build fails, that day falls back to a normal glass.timul game.
  - **When your idea is chosen:** on your device only, a confetti message says "Your game was chosen!", and Past Games gets a **Your game** section with every game built from your ideas, always playable for you.
  - **Save it to Past Games:** any game built from the Idea Box (including test builds) can be saved with **Save to Past Games** (on the Today card, the build popup and the results screen). Saved games appear under **Your saved games** at the top of Past Games and can be replayed any time; hover a tile and press × to remove it. When *your* idea is the one drawn, its game is saved there automatically. Saved games live in this browser's storage.
  - **Owner mode:** the site's creator can remove any idea, even private ones. Click **Owner sign-in** under "Everyone's ideas" and enter your `ADMIN_KEY` (from `.env.local`, and set the same value in Vercel). Every idea then gets a **Remove** button. While signed in as owner, **every game is unlocked for you** (all Past Games and free play of every mode) without a subscription, and **Manage** has an **All games** section to jump into any game type. Wrong keys are limited to 10 tries an hour. When running locally without the database, owner mode works on the ideas stored in your browser without a key.
  - **Safety:** generated games run in a sandboxed iframe with no same-origin access and a Content-Security-Policy that blocks all network requests, so a game can't read the page, cookies, storage or send data anywhere. The server also rejects code that uses network, eval or storage APIs.
  - **Test the draw (owner only):** in owner mode, "Test the draw" draws an idea (or, if the box is empty, has Claude invent one), actually builds it, and makes it today's game on your device only. Press it again as often as you like; "Undo test" puts things back. The server only runs test builds for the owner key (or anyone on a local dev server with `ALLOW_TEST_BUILDS=1`).
  - **No bad language:** names, descriptions and credits are checked for curse words and slurs (including leetspeak like `sh!t` and spaced-out letters) on the page and again on the server (`api/_words.js`). The generated game's goal and instructions are checked too.
- **Every day is a different game.** Days 1–15 are fifteen different game types. After that every type comes back once per 15 days with *different rules*, not just a new name (Koi Frenzy has 11 fast koi, Giant Wrap has palm-sized bubbles, Northern Sky has no guide lines, Storm Rush is 30 seconds with twice the black glass…). When the hand-made list (45 days) runs out, a generator walks each type through a grid of rule settings, never reusing one. Checked: no two days in the first 1,390 share the same type, rules and goal, no type appears two days running, and no name repeats.
- **Past games from the last 7 days are free for everyone.** **glass.timul+** ($1.99/month or $14.99/year) unlocks every older past day's game, plus free play of all fourteen modes.

The fourteen modes that the daily games are built from:

| Mode | What you do |
|---|---|
| **Smash** | Your camera sits behind fogged glass. Write in the fog with a finger, then punch or swipe fast to crack and shatter it. Shards pile up and you can sweep them around. |
| **Pop** | Bubble wrap. Pinch a bubble to pop it, or pinch and drag to pop a whole row. |
| **Sand** | **Draw**: a zen sand tray. Your finger carves grooves, dig deeper for rainbow sand and hidden gems, and pinch to rake. **Laser**: point a finger gun to burn through falling sand. |
| **Bubbles** | Pinch to blow a soap bubble, let go to release it, and poke to pop. Pops play notes from a calm musical scale. |
| **Rush** | A 45-second arcade round. Swipe through flying glass for combos. |
| **Harp** | Strings of light across the screen. Every fingertip that crosses a string plucks a note. Themes change the scale (pentatonic, minor, dreamy, Japanese *in*). |
| **Pond** | A rippling koi pond. Trail a finger to make waves, pinch to drop food, and the koi come to eat. Lily pads bob on the ripples. |
| **Slime** | A glossy blob on springs. Press fingertips in to make dimples (glitter gets pulled in), pinch the rim and pull to stretch it. |
| **Fireflies** | A night meadow. Hold out an open hand and fireflies gather; pinch to catch them and they fly into a glowing jar. |
| **Ink** | Paper marbling. Pinch to drop ink, which pushes older ink into rings; swirl a finger to comb it into patterns. |
| **Grove** | Grow a forest. Pick up tools from the shelf: Seeds (pinch on soil to plant), Watering can (pinch to pour; trees go thirsty and stop growing), Rake (sweep through leaves and weeds, which slow growth) and Speed up (fast-forwards time ×4 for 6s, 18s recharge). Fully grown trees move to the forest on the hills and free the plot. |
| **Carve** | Soap cutting. Swipe down through the bar to score it into columns, swipe across to slice a layer off; scored layers crumble into cubes with a crunchy sound. |
| **Stars** | Constellations. Pinch a star and drag to the next to draw the lines; finish all of them to wake the constellation. Some days hide the guide lines. |
| **Paint** | A 6-round drawing challenge. Pinch to paint the prompt (line, circle, star, heart…). Each round is harder: the guide fades, then only flashes before vanishing, and the accuracy tolerance tightens. Accuracy = coverage (did you trace all of it?) × precision (did you stay on it?). |

Every sound is synthesized live and panned to where it happens on screen. Sound can be adjusted on the home screen or with **Sound** in-game: sliders for Music (off by default), Ambience and Effects, a Mute button, and five soundscapes: Rain, Ocean, Forest (birdsong), Night (crickets, frogs and an owl) and Fireside.

Keys: `M` mutes music, `S` saves a photo, `R` records a clip. Subscribers in free play can use `1`–`9`, `0`, `-` and `=` (Carve and Stars are on the mode bar) to switch modes.

Hand tracking uses [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) and runs entirely in the browser. No video is uploaded. Mouse and touch work too.

## Design

The look is documented in [DESIGN.md](DESIGN.md) (awesome-design-md format: Raycast-style dark surfaces, Spotify-style art tiles, Hallmark floor rules). The tokens are in the `:root` block at the top of `index.html`.

## Settings (top of the "DAILY GAMES" section in `index.html`)

- `LAUNCH`: the date of Day #1. Set this to your launch day.
- `CATALOG`: the hand-made daily games, one per day in order. Each entry picks a mode, a theme (colours *and* rules such as `koiN`, `wrapSize`, `strings`, `rushTime`, `toughness`, `starHints`) and a goal. After it runs out, `GEN_RULES` generates new days. Add entries to the end; changing earlier ones changes past days.
- `FREE_DAILY`: whether today's game is free for everyone (recommended: it's what builds the daily habit).
- `PLANS`: the glass.timul+ plans on the upgrade screen ($19.99/year, picked by default, or $2.99/month). Paste a Stripe Payment Link into each plan's `url` to take payments.
- `STATS_URL`: where finish times and scores are sent for the player comparison (default `/api/result`).
- `IDEAS_URL`: the Idea Box endpoint (default `/api/suggest`).

## Comparing with other players

`api/result.js` is a tiny Vercel serverless function. It stores every finish time per day in Upstash Redis, plus a score for games that have one (average drawing accuracy for Paint, points for Rush). The results screen then shows, for each: your percentile, a histogram of everyone's results with your bar highlighted and a dashed line at the average, and how far above or below the average you were.

1. Deploy the folder to Vercel (`npx vercel`).
2. Create a free Upstash Redis database (Vercel's Storage tab can add one), and set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in the project's environment variables.
3. Redeploy. The results screen will now show "Faster than 72% of players" with a chart, and the Idea Box (`api/suggest.js`, same database) is shared by everyone.

Until that's set up (or when running locally), the results screen compares you against your own personal best and your own score history, and Idea Box ideas are kept on that device only.

**Moderation:** Idea Box names and descriptions are shown to every player. They are length-limited, stripped of markup and always displayed as plain text, and posting is rate-limited, but nothing filters what people write. Review the `glass:ideas` list in Redis (or add a word filter or an approval step) before you rely on it with a public audience. It never shows made-up numbers. Anyone can post a time to the endpoint, so treat rankings as for fun until there are real accounts.

## Put it online with Vercel (stats, Idea Box and AI-built games)

Everything below is free except the Claude builds (about $5–12 a month for one new game a day).

1. **Put the code on Vercel.** Either push this folder to a GitHub repository and, on vercel.com, choose **Add New → Project**, import the repository and press **Deploy** (Framework preset: *Other*). Or, in Terminal in this folder, run `npx vercel` and follow the prompts.
2. **Add the database (stats + Idea Box).** In your Vercel project open **Storage → Create Database → Upstash for Redis** (free tier), and **connect it to the project**. Vercel adds the database settings for you (`KV_REST_API_URL`/`KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL`/`_TOKEN`; both work).
3. **Add your secrets** in **Settings → Environment Variables** (copy the values from your private `.env.local`):
   - `ANTHROPIC_API_KEY`: your Claude key. It stays on the server; visitors never see it.
   - `ADMIN_KEY`: your owner key, for Owner sign-in.
   - `CRON_SECRET`: lets Vercel's daily job (00:05 US Eastern) draw and build each day's game; anyone without it is refused.
   - Do **not** add `ALLOW_TEST_BUILDS` (it's ignored on Vercel anyway).
4. **Redeploy** (Deployments → ⋯ → Redeploy) so the settings take effect.
5. **Owner tools:** open `https://your-site.vercel.app/?owner`, go to **Idea Box**, click **Owner sign-in** and paste your `ADMIN_KEY`. Visitors never see the sign-in link, the Remove buttons or Test the draw.

Stats: once the database is connected, the results screen shows "Faster than X% of players" with a chart as soon as at least two people finish the same day's game.

What visitors can't do: use your Claude key (it never leaves the server, and only the once-a-day build or your owner key can trigger a build), see private ideas, remove ideas, or run test draws. `.vercelignore` keeps `.env.local` and the local dev server from ever being uploaded.

## Idea Box: building games with Claude

The Idea Box, its draws and building games need the Vercel functions in `api/` (a plain static server can't run them).

1. `npm install` (installs `@anthropic-ai/sdk`).
2. Set these environment variables in Vercel (and in `.env.local` for `vercel dev`):
   - `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`: the same database as the stats.
   - `ANTHROPIC_API_KEY`: used by `api/build.js` to write each drawn idea's game.
   - `CRON_SECRET` (recommended): Vercel sends it to the daily cron so nobody else can trigger it.
   - `ADMIN_KEY`: your secret owner key for removing ideas (a random one was put in `.env.local`).
   - `ALLOW_TEST_BUILDS=1`: only for local testing, enables the "Test the draw" button's builds. Leave it unset in production so strangers can't run up your bill.
3. Run locally with `npx vercel dev` (instead of `python3 -m http.server`), open `http://localhost:3000`, drop an idea in the Idea Box, then press **Test the draw**.

**Cost:** the daily game is sent through the **Message Batches API at half price** (it isn't needed instantly; usually ready within minutes, and if a batch fails or takes over 2 hours it's built normally). Owner test draws and rebuilds are capped at `EXTRA_BUILDS_PER_DAY` (default 2) per day. Every day costs one build at batch prices, whether it's a player's idea or an invention. Players' ideas are built by Claude Opus 5.5 at medium effort, capped at 24,000 output tokens (roughly $0.10–$0.25 at batch prices). Games Claude invents itself (empty Idea Box) use the cheaper Claude Sonnet 5.5, capped at 16,000 output tokens and asked for about 120–200 lines and to play-test the game in its head first (roughly $0.05–$0.12 at batch prices). Set `INVENT_MODEL` to change that model (`claude-opus-5-5` for top quality, `claude-haiku-5-5` for the lowest cost). Sometimes a short second pass at low effort fixes a problem. A new game every day comes to roughly $2–5 a month. Also set a monthly spend limit in your Anthropic console as a safety net. Test builds cost the same each time. Builds can take one to three minutes; the function is allowed 300 seconds (`maxDuration`).

Without these, the app still works: ideas are saved on your device, and a drawn idea shows a note that it becomes a game once the server is connected.

## Before charging money

The subscription check is currently **client-side only**. Anyone can unlock it with `?plus=1` in the URL. That's fine for testing, but real subscriptions need a small backend:

1. **Payments**: create a product in Stripe and use a Payment Link or Checkout.
2. **Accounts**: add a login (Supabase Auth, Clerk or Firebase Auth) so you know who paid.
3. **Verification**: a Stripe webhook marks the user as subscribed in your database, and the app asks the server "is this user glass.timul+?" instead of reading `localStorage`.
4. **Gating**: to truly lock past games, serve each day's config from the server only to subscribers.

## Run locally

The camera only works on `localhost` or over HTTPS:

```sh
python3 -m http.server 8000
# open http://127.0.0.1:8000
```

## Put it online

It's one static `index.html`, so any static host works: GitHub Pages, Netlify Drop (https://app.netlify.com/drop) or `npx vercel`.

## Usage metrics (owner only)

The page sends anonymous counts to `api/ping.js`: once per browser per day it says "visited" and, after finishing the day's game, "played", plus the day this browser first opened glass. No names, ids or cookies are sent.

Open `/api/metrics?key=<ADMIN_KEY>&days=30` to see daily visitors, players, new players, play rate, and day-1 and day-7 return rates. A browser counts as one player, so one child on two devices counts twice. Run `npm test` to check the math.
