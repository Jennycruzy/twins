# TWINS

TWINS is a personal agent that sends a fake you to every shop first, catches who your email really goes to, and fights back so the real you never gets sold.

> You clicked "Decline". Allbirds sent your email to Facebook anyway, and sent it to Attentive while you were still typing.

**Try it:** paste a shop into the Twin Room, or email `twins@agentmail.to` with "check allbirds.com".

<!-- RESULTS -->

## What it does

1. **You give it a goal in plain words.** "Is it safe to sign up to allbirds.com?" on the page, or by email.
2. **It makes a twin.** A first name and a real inbox of its own (`mira.bc4943@agentmail.to`). The twin, not you, gives its email to the shop.
3. **It sends the twin into a sealed room.** A Fly Sprite restored to a clean checkpoint before every visit: a browser that has never seen the shop, in Amsterdam, so the shop sees an EU visitor.
4. **The twin behaves like a careful person.** The agent reads the page, refuses cookies ("Reject all", "Decline", "necessary only"), finds the newsletter box, types the twin's address and presses submit. Every step is chosen by the model and written down with its reason.
5. **A recorder the agent cannot touch writes down every company that receives the address,** in plain text, URL-encoded, base64, MD5, SHA-1 or SHA-256, before and after submit, in a hash-chained log.
6. **It checks itself.** Fresh restore, second visit. A company counts only if it shows up both times. Disguised hosts are unmasked through DNS (`khmms.allbirds.com` is really Attentive).
7. **It locks the door.** It sets the room's Sprite network policy to refuse those exact hosts, restores the clean checkpoint, and signs up again to prove the sign-up still works and nothing leaves.
8. **It fights back.** It reads the shop's own privacy policy (Apify), finds the line about each company (Pinecone), and writes an erasure demand from the twin's inbox under GDPR, UK GDPR or CCPA, quoting the policy and linking the public proof.
9. **It keeps watching.** Mail to the twin's inbox is sorted: receipts come to you in your own thread, marketing is held, and mail from a company the twin never met is flagged as proof the address travelled.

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
 you ──► twins-home  (the agent, the page, the evidence)        connectors: Ollama, AgentMail, Apify, Pinecone, warden
            │
            │  warden connector (home holds no key)
            ▼
         twins-warden (holds the only Sprites key; forwards 6 room operations, refuses everything else;
            │          may only talk to api.sprites.dev)
            ▼
         twins-room   (sealed browser + recorder; no keys, no connectors; reset to a clean checkpoint every visit)
```

Fly's gateway will not let a connector point back at the Sprites API itself, so one Sprite has to hold a Sprites key to reset and lock the room. The warden is that Sprite, and it can do only this: read a room, list its checkpoints, restore one, read or set its network policy, run `curl` against the room's own browser daemon, and read files under the room's evidence folder (`src/warden/warden.ts`, tested in `test/warden.test.ts`).

## The connectors and what each one does

| Connector | Job |
|---|---|
| **Ollama** | The agent's brain. Every step is a tool call chosen by the model: look, click, type, finish the visit, lock, research, write. |
| **AgentMail** | A real inbox for every twin; the front door `twins@agentmail.to`; erasure demands sent from the twin; replies and new mail coming back. |
| **Apify** | Website Content Crawler reads each shop's privacy, cookie and contact pages. |
| **Pinecone** | Holds those pages so the agent can find the exact line about Meta or TikTok in the shop's own policy, and holds twin mail so the same campaign reaching two twins points at a common buyer. |
| **warden** (custom API) | Lets home reset, lock and drive the room without holding a key. |

## It's an agent

One model-driven loop (`src/agent/agent.ts`). It gets a goal in plain words, picks one tool at a time, reads the result and decides the next step. It handles pop-ups and cookie banners it has never seen, decides when evidence is enough, when to lock, whom to write to, and when to come back. Fixed code only records: the recorder, the role table, the self-check and the letter's legal text cannot be steered by the model.

Every step is shown live in the Twin Room and saved in `steps.jsonl` with the model's reason.

## Check it yourself, no keys

```
git clone https://github.com/Jennycruzy/twins
cd twins && npm ci && npx twins verify
```

`verify` recomputes every verdict and every number on the Leak Board from the raw captures in `evidence/`, checks every file against its SHA-256 manifest and every capture against its hash chain, and fails if anything was edited after its run.

## How we check (the published method)

- **Leak** = an ad network or identity company receives the twin's address after the twin refused cookies or when no choice was offered, or any outside company receives it before submit. Seen on 2 of 2 fresh visits.
- **Not a leak**: the shop itself, its host or CDN, and the shop's own mail tool after submit. Unknown hosts are shown, never counted.
- Full table: `src/roles.ts`. Method page: `/method.html` in the Twin Room.

## Run it on your own Fly account

1. Create three Sprites: `twins-home`, `twins-room`, `twins-warden`.
2. In the room: copy the repo, `npm ci`, install Chromium headless shell, add the `roomd` service, take a checkpoint.
3. In the warden: put a Sprites token in `/home/sprite/.warden/sprites.token`, the SHA-256 of a gate secret in `gate.sha256`, add the `warden` service, set its network policy to allow only `api.sprites.dev`, make its URL public.
4. Add connectors for Ollama, AgentMail, Apify and Pinecone, and a Custom API connector `warden` (base URL = the warden URL, token = the gate secret). Allow them for `twins-home` only.
5. In home: write connection ids to `/home/sprite/twins.env` and start the `home` service on port 8080.

## Tests

`npm test`: needles and hashes, role table, CNAME unmask, self-check, letters, the warden allowlist, and the full agent loop on local test shops (a leaky shop and a clean control), plus a tamper test.

Built during Fly.io Hacksgiving 2026. MIT licence.
