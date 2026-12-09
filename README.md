# MediaMinded Quest

The guild's quest board at https://mediaminded.quest. Players pick a class, work quest objectives with their party, turn quests in, and earn XP, gold and titles once the Guildmaster approves. There's a leaderboard, achievements and a Guild Hall admin panel.

## How it fits together

| Piece | Where | What it does |
| --- | --- | --- |
| `docs/` | GitHub Pages, custom domain `mediaminded.quest` | The whole site: one static `index.html` |
| `api/index.mjs` | Neon Function `api` in project `mediaminded-quest` (`fragrant-silence-76086829`, branch `br-delicate-truth-be1xby56`) | Thin HTTP layer; passes each request to Postgres |
| `db/schema.sql`, `db/logic.sql` | Neon Postgres, schema `quest` | Tables, and `quest.api()` which holds all game rules (sign-in, quests, approvals, XP) |

API URL: `https://br-delicate-truth-be1xby56-api.compute.c-9.us-east-2.aws.neon.tech` (also registered as `api.mediaminded.quest` once its CNAME exists).

## Sign-in

Name + PIN. PINs are bcrypt-hashed in the database; 5 wrong tries lock a name for 15 minutes. Sessions last 30 days. The Guildmaster adds players and sets or resets PINs in the Guild Hall.

## Rules

- A quest has a party. The party shares objective checkmarks; any member can turn it in.
- Turn-ins wait for the Guildmaster. Approving pays the quest's XP and gold to every party member and grants its title.
- A quest can require an earlier quest; it stays locked until that one is complete.
- Levels: reaching level L takes `500(L-1) + 125(L-1)(L-2)` total XP (level 2 at 500, 3 at 1,250, 4 at 2,250, 5 at 3,500, ...).

## Changing things

- Site: edit `docs/index.html`, push to `main`.
- Game rules: edit `db/logic.sql` and run it against the database (it is all `create or replace`).
- API layer: rarely needed; redeploy the `api` function with `neon functions deploy api --src api/index.mjs --no-bundle`.
