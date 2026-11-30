# TWINS

**Mira dies so your email doesn't.**

**[▶ Watch the film on YouTube (2:59)](https://youtu.be/iRusls1uKSs)** · **[Watch her die in one minute](https://twins-home-b65di.sprites.app)** · **[Ask before you sign up](https://twins-home-b65di.sprites.app/ask)** · **[The graveyard](https://twins-home-b65di.sprites.app/board)**

<a href="https://twins-home-b65di.sprites.app"><img src="docs/landing.jpg" alt="The TWINS home page: Mira dies so your email doesn't, next to the gravestone of Mira #20, who died at allbirds.com" width="860"></a>

TWINS is a personal agent that never lets a shop see your email. Before you sign up anywhere, it sends one of Mira's sisters instead: a woman who does not exist, born in a sealed Fly Sprite in Amsterdam, with an address that belongs to that one shop. She clicks "Reject all" like a careful person, signs up to the newsletter, and a recorder she cannot touch writes down every company her address reaches.

When a shop hands her email to Meta after she said no, **she dies.** She gets a gravestone that names who got her. **Fly locks those exits from outside her computer and brings her back clean** to prove the sign-up still works without the leak. **Her eulogy is a legal demand**, sent from her own inbox, quoting the shop's own privacy policy. **Her ghost goes back** later to check. You use her address at that shop instead of yours: receipts reach you, the marketing stays with her.

> **The Allbirds case.** Her browser said "do not sell or share" (Global Privacy Control). She clicked "Decline". Allbirds gave her email to Attentive, Meta, Pinterest and TikTok anyway, and Attentive had it **before she pressed submit**. Same companies on 2 of 2 fresh visits. Allbirds' own privacy policy: *"We recognize the Global Privacy Control (GPC) browser signal as a valid request to opt out of the sale or sharing of personal information and of targeted advertising, where required by applicable law."* Fly's lock stopped all four. The erasure demand went to help@allbirds.com from her inbox.

## Judges, start here (about a minute each)

1. **Watch the film on YouTube:** [https://youtu.be/iRusls1uKSs](https://youtu.be/iRusls1uKSs) (2:59: a live run start to finish, and real commands on our Fly Sprites).
2. **Watch her die.** Open [the site](https://twins-home-b65di.sprites.app) and press **Watch her die · 1 min**: the real Allbirds visit replayed from its own evidence (her screen, each request at the moment it left, the lock, her gravestone), told by Mira.
3. **Ask before you sign up.** Type a shop into [Ask](https://twins-home-b65di.sprites.app/ask), say `everlane.com` or `harrys.com`. The answer is instant, with her address to use there instead of yours. There is a one-click bookmarklet for any shop page.
4. **Send a sister.** In the [Twin Room](https://twins-home-b65di.sprites.app/room), paste a shop no sister has visited and watch every step live (about ten minutes). Or email `twins@agentmail.to` with "check <shop>".
5. **Don't trust us.** `git clone https://github.com/Jennycruzy/twins && cd twins && npm ci && npx twins verify` recomputes every verdict and every number below from the raw network logs, with no keys, in under a second, and fails if one byte changed.

## Judge's verification path

**Start here, about a minute each:** open https://twins-home-b65di.sprites.app and press **"Watch her die · 1 min"** (the real Allbirds visit replayed from its own evidence); try https://twins-home-b65di.sprites.app/ask with `everlane.com` (an instant answer and her address to use instead of yours); or send a sister to a new shop in the [Twin Room](https://twins-home-b65di.sprites.app/room) (about ten minutes, every step live).

**It runs on three Sprites:** `twins-home` (the agent and the site), `twins-room` (the sealed browser she lives and dies in, restored to a clean checkpoint before every visit, with no keys; every connector answers 403 from inside) and `twins-warden` (the only Sprites key). The lock is a Sprite network policy set from outside the room, and from inside the room the blocked trackers cannot be reached while the shop still loads.

**Every number is recomputed** from the raw network logs by `npx twins verify` on a fresh clone, with no keys, in under a second. The rules that keep it honest (two fresh visits or it does not count, a visit counts only if the page loaded, a sealed hash-chained recorder, verdicts and obituaries written by fixed code, not the model) are in [The hard parts, and how we kept them honest](#the-hard-parts-and-how-we-kept-them-honest).

**Demo video** (2:59, a live run start to finish and real commands on our Fly Sprites): https://youtu.be/iRusls1uKSs

## Her life, and the machine under each part of it

```mermaid
flowchart LR
    A["Born<br/><sub>Sprite restored to a clean checkpoint</sub>"] --> B["Says no<br/><sub>agent clicks Reject all, or sends GPC</sub>"]
    B --> C["Signs up<br/><sub>her own address for this shop</sub>"]
    C --> D{"Dies?<br/><sub>recorder: same company on 2 fresh visits</sub>"}
    D -- yes --> E["Funeral<br/><sub>gravestone + the shop's own policy sentence</sub>"]
    E --> F["Reborn<br/><sub>Sprite network policy locks the exits, from outside</sub>"]
    F --> G["Eulogy<br/><sub>erasure demand from her AgentMail inbox</sub>"]
    G --> H["Haunts<br/><sub>the agent schedules her own re-check</sub>"]
    D -- no --> I["Lives<br/><sub>her address is safe to use there</sub>"]
```

| | |
|---|---|
| <img src="docs/replay.jpg" alt="The one-minute replay: visit 2, Attentive before submit, then Meta, Pinterest, TikTok"> | <img src="docs/live-gravestone.jpg" alt="The gravestone of Mira #24 at the end of a live run on everlane.com, with Hear her eulogy"> |
| **The replay.** Each request carrying her address lights up at the moment it really left. Visit 2 shows the same companies as visit 1. | **A live run, finished.** Mira #24, sent from the Twin Room to everlane.com tonight. Her obituary is written by fixed code from the case files. |
| <img src="docs/ask.jpg" alt="Ask: is it safe to give everlane.com your email? No. Mira #24 died there, with her address to use instead"> | <img src="docs/graveyard.jpg" alt="The Leak Board as a graveyard of sisters, each with who got her and the shop's own policy sentence"> |
| **Ask before you sign up.** An instant answer, and her address to use instead of yours. | **The graveyard.** Every shop, who got her, and the shop's own words beside it. |

## What we found

Every line below is written by `twins readme` from the evidence in this repo, and every one is re-checked by `npx twins verify` with no keys.

<!-- SHOW -->
- **7 of 12 shops gave a sister's email to ad or identity companies after she refused cookies or was offered no choice**, on 2 of 2 fresh visits: allbirds.com → Attentive, Meta (Facebook), Pinterest, TikTok; everlane.com → Attentive, Pinterest, TikTok; marinelayer.com → AppLovin, Meta (Facebook), TikTok, X (Twitter); ritual.com → Pinterest; ruggable.com → an identity-graph domain, Pinterest; taylorstitch.com → TikTok; tentree.com → Attentive.
- **Fly's network lock stopped 7 of 7 of those leaks.** Same shop, fresh visit, sign-up still works, nothing leaves.
- **Mira has died 69 times.** Her sealed Sprite is restored to a clean checkpoint before every visit, in seconds.
- **Every verdict ends in her obituary** (7 buried, 4 alive). It is written from the case files by fixed code, never the model, so every line can be checked on the proof page; it is the answer emailed to the owner, it is carved on her gravestone, and the page reads it aloud.
- **In ruggable.com's own words:** its privacy policy says "If you block or reject cookies, not all of the tracking described here will stop." The policy never names an identity-graph domain; the sister's email went to an identity-graph domain anyway.
- **In tentree.com's own words:** its privacy policy says "If we need to use or disclose any Personal Information in a way not identified in this Privacy Policy, we will notify you and/or obtain consent as required under applicable privacy laws." The policy never names Attentive; the sister's email went to Attentive anyway.
- **In ritual.com's own words:** its privacy policy says "Most browsers provide you with the ability to disable, decline, or clear cookies and local storage; please check your browser's settings for further information." The policy never names Pinterest; the sister's email went to Pinterest anyway.
- **In taylorstitch.com's own words:** its privacy policy says "We do not sell, rent, or share your personal information - including your mobile opt-in and SMS consent data - with third parties for advertising purposes." The policy never names TikTok; the sister's email went to TikTok anyway.
- **In allbirds.com's own words:** its privacy policy says "We recognize the Global Privacy Control (GPC) browser signal as a valid request to opt out of the sale or sharing of personal information and of targeted advertising, where required by applicable law." The policy never names Meta (Facebook), Attentive, TikTok, Pinterest; the sister's email went to Meta (Facebook), Attentive, TikTok, Pinterest anyway.
- **In marinelayer.com's own words:** The policy never names TikTok, AppLovin, X (Twitter); the sister's email went to TikTok, AppLovin, X (Twitter) anyway.
- **In everlane.com's own words:** its privacy policy says "Most browsers allow you to block and delete cookies." The policy never names Attentive, Pinterest; the sister's email went to Attentive, Pinterest anyway.
- **The sealed room holds no keys.** Every connector called from inside it answers 403 (`twins sealed-check`).
- **24 sisters, one address per shop.** No shop has ever seen the owner's real email.
- **2 legal demands sent from a woman who does not exist, and tentree.com, allbirds.com wrote back.** Replies are read and judged by the agent.
- **729 evidence files filed in Box,** one folder per case; `twins verify --box` downloads every copy and checks its hash.
- **15 re-checks the agent scheduled for itself;** an outside clock (`ops/clock.sh`, hourly) wakes the sleeping home Sprite, which starts each one when it falls due.
<!-- /SHOW -->

<!-- RESULTS -->
**7 of 12** shops a twin could sign up to sent its email to an ad network or identity company, or to an outside company before submit, on two fresh visits, after the twin refused cookies or was offered no choice. Visitor: Netherlands (EU). The lock stopped 7 of 7 of those leaks.

| Shop | Who got the email | What the twin clicked |
|---|---|---|
| allbirds.com | Attentive, Meta (Facebook), Pinterest, TikTok | GPC signal on, clicked "Decline" |
| everlane.com | Attentive, Pinterest, TikTok | clicked "REJECT ALL" |
| marinelayer.com | AppLovin, Meta (Facebook), TikTok, X (Twitter) | clicked "Reject All" |
| ritual.com | Pinterest | no cookie choice offered |
| ruggable.com | an identity-graph domain, Pinterest | no cookie choice offered |
| taylorstitch.com | TikTok | clicked "Deny" |
| tentree.com | Attentive | clicked "Decline" |

Every row is recomputed by `npx twins verify` from `evidence/`. 4 shops were clean; 3 could not be tested (bot checks or no sign-up box) and are shown as such on the Leak Board.

How the shops were chosen: the shop lists are in `shops/` (58 US direct-to-consumer brands, 39 UK and EU shops). The agent's own sweep took the US list in order (Away to Gorjana). Allbirds, Everlane, Marine Layer, Taylor Stitch, Ritual, Knix and Chubbies were added by hand because an earlier scripted test of both lists caught them passing the email on; their verdicts here come only from the agent's own fresh visits.
<!-- /RESULTS -->

## What it does

1. **You give it a goal in plain words.** "Is it safe to sign up to allbirds.com?" on the page, or by email.
2. **It makes a sister.** A first name and an address of her own for this one shop (`mira.bc4943+<shop>-<tag>@agentmail.to`). She, not you, gives her email to the shop.
3. **It sends her into a sealed room.** A Fly Sprite restored to a clean checkpoint before every visit: a browser that has never seen the shop, in Amsterdam, so the shop sees an EU visitor.
4. **She behaves like a careful person.** The agent reads the page, refuses cookies ("Reject all", "Decline", "necessary only"), finds the newsletter box, types her address, leaves the field and presses submit. Every step is chosen by the model and written down with its reason.
5. **A recorder the agent cannot touch writes down every company that receives the address,** in plain text, URL-encoded, base64, MD5, SHA-1 or SHA-256, before and after submit, in a hash-chained log.
6. **It checks itself.** Fresh restore, second visit. A company counts only if it shows up both times. Disguised hosts are unmasked through DNS (`khmms.allbirds.com` is really Attentive).
7. **It locks the door.** It sets the room's Sprite network policy to refuse those exact hosts, restores the clean checkpoint, and signs up again to prove the sign-up still works and nothing leaves.
8. **It fights back.** It reads the shop's own privacy policy (Apify), finds the line about each company (Pinecone), and writes an erasure demand from her inbox under GDPR, UK GDPR or CCPA, quoting the policy and linking the public proof.
9. **It keeps watching.** Mail to each sister is tied to her shop by her own address: receipts come to you in your own thread, marketing is held, replies to her legal demands are read and judged (done, asks for more, refused, or auto-reply), and mail from a company she never met is flagged.
10. **It files and comes back.** Each case is filed in your Box, and the agent sets its own date to re-check the shop. Home sleeps between jobs; an hourly outside clock (`ops/clock.sh`) wakes it, and it starts each re-check when it falls due.
11. **It tells you in her words.** The answer is the sister's obituary (or her good news): what she clicked, who got her address, what the shop's own policy leaves out, the exits Fly locked, how many times she was wiped, when her ghost goes back, and the address to use instead. Fixed code writes it from the case files; the model never does.

## Why it only makes sense on Fly Sprites

Fly's pitch for connectors is that "credentials never enter the computer". TWINS gives people the same deal for their email: **your real address never enters the shop's computer, or even the twin's.**

| Fly piece | Its job in TWINS |
|---|---|
| **Sprite checkpoints** | Every visit starts from the same clean room. That is what makes "seen on 2 of 2 fresh visits" mean something. Restore time is shown on every run. |
| **Sprite network policy** | The lock. After a leak, the room refuses the tracker hosts; the next visit proves it. |
| **Sealed Sprite** | The shop's code runs in a room that holds no keys, no connectors and no real data. Every connector call from the room gets 403 (tested). |
| **Connectors** | Every outside service is reached through the gateway. No key is in any agent Sprite. |
| **Sprite URL + services** | The Twin Room and Leak Board are served by the home Sprite, which wakes on request. |
| **Sleep** | Rooms and the warden cost nothing while they wait. |

### Three Sprites

```
 you ──► twins-home  (the agent, the page, the evidence)        connectors: Ollama, AgentMail, Apify, Pinecone, Box, warden
            │
            │  warden connector (home holds no key)
            ▼
         twins-warden (holds the only Sprites key; forwards 6 room operations, refuses everything else;
            │          may only talk to api.sprites.dev)
            ▼
         twins-room   (sealed browser + recorder; no keys, no connectors; reset to a clean checkpoint every visit)
```

Fly's gateway will not let a connector point back at the Sprites API itself, so one Sprite has to hold a Sprites key to reset and lock the room. The warden is that Sprite, and it can do only this: read a room, list its checkpoints, restore one, read or set its network policy, run `curl` against the room's own browser daemon, and read files under the room's evidence folder (`src/warden/warden.ts`, tested in `test/warden.test.ts`).

### Measured on Fly

Read live from every saved visit (`/api/timings`, also on the [method page](https://twins-home-b65di.sprites.app/method.html)):

| | Fastest | Typical | Slowest | Times |
|---|---|---|---|---|
| Restore the sealed room to its clean checkpoint | 3.3 s | 4.4 s | 51.8 s | 61 |
| Set the lock (network policy, from outside the room) | 0.4 s | 1.1 s | 19.4 s | 13 |
| A whole check, start to finish | 7 s | 5 min | 16 min | 22 |

Sprites sleep when nobody calls them, and their timers sleep too. An outside clock (`ops/clock.sh`, hourly) wakes home, which starts any re-check that is due and reads new mail, and keeps calling while home says it is busy.

## The connectors and what each one does

| Connector | Job |
|---|---|
| **Ollama** | The agent's brain. Every step is a tool call chosen by the model: look, click, type, finish the visit, lock, research, write. |
| **AgentMail** | A real inbox for every twin; the front door `twins@agentmail.to`; erasure demands sent from the twin; replies and new mail coming back. |
| **Apify** | Website Content Crawler reads each shop's privacy, cookie and contact pages. |
| **Pinecone** | Holds those pages so the agent can find the exact line about Meta or TikTok in the shop's own policy, and holds twin mail so the same campaign reaching two twins points at a common buyer. |
| **Box** | Every finished case is filed in the owner's Box, file for file (`Twins/Cases/<shop>/<case>/`), with the verdict and each file's SHA-256 in its description. `twins verify --box` downloads every copy back and checks it. Only `twins-home` holds the grant. |
| **warden** (custom API) | Lets home reset, lock and drive the room without holding a key. |

## It's an agent

One model-driven loop (`src/agent/agent.ts`). It gets a goal in plain words, picks one tool at a time, reads the result and decides the next step. It handles pop-ups and cookie banners it has never seen, decides when evidence is enough, when to lock, whom to write to, and when to come back. Fixed code only records: the recorder, the role table, the self-check and the letter's legal text cannot be steered by the model.

Every step is shown live in the Twin Room and saved in `steps.jsonl` with the model's reason.

## The hard parts, and how we kept them honest

A claim like "this shop sold my email" has to survive a hostile reader. These rules are fixed code the agent cannot change, and each one has a test:

- **Two fresh visits or it does not count.** The room is restored to the same clean checkpoint before every visit. A company counts only if it got her address on every fresh visit; seen once is a "maybe" and stays a maybe (Chubbies is on the board as exactly that).
- **A visit counts only if the shop's page loaded and she reached the sign-up box.** Knix never loaded in the room on three tries, so it is "not tested", not "safe".
- **Every visit is done the same way.** Typing her address always ends by leaving the field with Tab, because some trackers fire on that; visits that differ would not be comparable.
- **The recorder is sealed.** Every line of the network log carries a hash of the line before it. When a visit is saved the log is sealed and its last hash goes into `run.json`; nothing after that hash is counted, and `verify` fails if any line was changed.
- **Disguised trackers are unmasked.** `khmms.allbirds.com` looks like Allbirds; its DNS says Attentive. Hosts are matched against a published table (`src/roles.ts`); unknown hosts are shown and never counted.
- **A negative control.** The test suite runs the whole agent against a test shop that never shares the address, and it must come back clean.
- **The model never writes the verdict or the obituary.** The verdict is the fixed self-check; the obituary is built by `src/obituary.ts` from the case files, so every line can be checked on the proof page.
- **Nothing is sent in your name without you.** Letters go out only to shops the owner lists (`TWINS_SEND_LETTERS_TO`); every other letter is written, shown and held.
- **How the shops were chosen is published** under the results above, including the ones added by hand.

## Check it yourself, no keys

```
git clone https://github.com/Jennycruzy/twins
cd twins && npm ci && npx twins verify
```

`verify` runs in well under a second. It recomputes every verdict and every number on the Leak Board from the raw captures in `evidence/`, checks every file against its SHA-256 manifest and every capture against its hash chain, and fails if anything was edited after its run.

## How we check (the published method)

- **Leak** = an ad network or identity company receives the twin's address after the twin refused cookies or when no choice was offered, or any outside company receives it before submit. Seen on 2 of 2 fresh visits.
- **Not a leak**: the shop itself, its host or CDN, and the shop's own mail tool after submit. Unknown hosts are shown, never counted.
- Full table: `src/roles.ts`. Method page: `/method.html` in the Twin Room.

## Where things are

| Path | What it is |
|---|---|
| `src/agent/agent.ts` | The agent: one model-driven loop, its tools, the visit cap, retries |
| `src/room/roomd.ts` | The sealed room's browser and recorder (runs inside `twins-room`) |
| `src/room/client.ts` | Driving the room through the warden: restore, lock, act |
| `src/warden/warden.ts` | The only holder of the Sprites key; an allowlist of six room operations |
| `src/classify.ts`, `src/roles.ts`, `src/unmask.ts` | Who received the address, and the self-check |
| `src/evidence.ts` | Case files, hash-chained captures, manifests, `verify` |
| `src/obituary.ts`, `src/letters.ts` | Her obituary and her eulogy, from the case files |
| `src/home/` | The home Sprite: pages, live runs, mail, re-checks, the clock endpoint |
| `web/` | Landing page, Twin Room, Ask, Leak Board, case pages, the replay |
| `evidence/` | Every case, every visit, every screenshot and log |
| `ops/clock.sh` | The outside clock that wakes the sleeping home Sprite |

## Run it on your own Fly account

1. Create three Sprites: `twins-home`, `twins-room`, `twins-warden`.
2. In the room: copy the repo, `npm ci`, install Chromium headless shell, add the `roomd` service, take a checkpoint.
3. In the warden: put a Sprites token in `/home/sprite/.warden/sprites.token`, the SHA-256 of a gate secret in `gate.sha256`, add the `warden` service, set its network policy to allow only `api.sprites.dev`, make its URL public.
4. Add connectors for Ollama, AgentMail, Apify, Pinecone and Box (OAuth), and a Custom API connector `warden` (base URL = the warden URL, token = the gate secret). Allow them for `twins-home` only.
5. In home: write connection ids to `/home/sprite/twins.env` and start the `home` service on port 8080.

## Tests

`npx playwright-core install chromium-headless-shell && npm test` (38 tests; the first command fetches the headless browser the room tests drive): needles and hashes, role table, CNAME unmask, self-check, the page-loaded rule, the sealed recorder head, letters and who may receive them, the obituary against the raw captures, model-call retries and keeping a verdict when a run dies, the clock and lookup endpoints, the warden allowlist, the CLI, and the full agent loop on local test shops (a leaky shop and a clean control), plus a tamper test, mail tied to the right shop, Box filing with a tampered Box copy caught, and the spending limit.

Built during Fly.io Hacksgiving 2026. MIT licence.
