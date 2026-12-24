// MediaMinded Quest writer (Neon Function "scribe"). A Guildmaster or admin describes a problem in a chat; Claude asks what it
// needs and drafts a quest in the site's style. Nothing is posted here: the draft goes into the usual quest form, where the
// writer checks it and posts it, and the database rules decide what it pays.
// Who may ask, and the daily limit, are in Postgres: quest.scribe_begin() in db/logic.sql. Needs ANTHROPIC_API_KEY.
import Anthropic from '@anthropic-ai/sdk';

const DB = process.env.DATABASE_URL;
const SQL_URL = 'https://' + new URL(DB).hostname.replace(/^[^.]+\./, 'api.') + '/sql';
const MODEL = 'claude-opus-5-5';

const cors = r => ({
  'Access-Control-Allow-Origin': r.headers.get('origin') || '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '600',
  'Vary': 'Origin',
});

class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }

async function sql(query, params) {
  const res = await fetch(SQL_URL, {
    method: 'POST',
    headers: { 'Neon-Connection-String': DB, 'Neon-Raw-Text-Output': 'true', 'Neon-Array-Mode': 'true', 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, params }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const m = /^\[(\d{3})\] ([\s\S]*)$/.exec(j.message || '');
    if (m) throw new Fail(+m[1], m[2]);
    console.error('db error', j.message || res.status);
    throw new Fail(500, 'Something went wrong on the server');
  }
  const v = j.rows?.[0]?.[0];
  return v ? JSON.parse(v) : null;
}

// What Claude sends back every time: something to say, and a draft once it has enough to write one.
const QUEST = {
  type: 'object', additionalProperties: false,
  required: ['title', 'giver', 'flavor', 'objectives', 'notes', 'level', 'claim_hours', 'elite', 'reward_title', 'reward_item'],
  properties: {
    title: { type: 'string' }, giver: { type: 'string' }, flavor: { type: 'string' },
    objectives: { type: 'array', items: { type: 'string' } }, notes: { type: 'string' },
    level: { type: 'integer' }, claim_hours: { type: 'integer' }, elite: { type: 'boolean' },
    reward_title: { type: 'string' }, reward_item: { type: 'string' },
  },
};
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['message', 'ready', 'quest'],
  properties: { message: { type: 'string' }, ready: { type: 'boolean' }, quest: QUEST },
};

const SYSTEM = `You write quests for MediaMinded Quest, a fantasy role-playing quest board that a sales company uses for real work. Managers (Guildmasters and admins) tell you about a problem they've seen in the business. You turn it into a quest that a hero (an employee) claims, finishes and turns in for XP and gold.

How you work:
- Write a draft as soon as you understand the problem well enough. Most managers give enough in one message; then draft right away.
- Ask a question only when you truly can't write a fair quest without it: you can't tell what is wrong, or nobody could tell when it's fixed. Ask at most two short questions at once, in plain words.
- When the manager asks for changes, send the whole quest again with the changes made.
- Never invent facts about the business: names of systems, people, numbers, dates or links that the manager didn't give you. If a detail matters and is missing, ask.
- Managers may paste screenshots. Use them to understand the problem: what screen it is, what looks wrong, what the numbers say. Describe what matters in words in the quest, since the screenshots aren't saved with it. Never copy a customer's personal details (names, phone numbers, emails, addresses) from a screenshot into the quest.

The most important rule: a quest states the problem and that it needs fixing. It never says how to fix it. The hero decides how. So:
- Objectives describe the finished result that anyone can check, never steps or methods. "Canvass calls have their own spot, away from the Phone Booth" is right. "Create a new folder and move the files" is wrong.
- No tips, tools, causes or suggested fixes anywhere, not in the story and not in the field notes.

The parts of a quest:
- title: short and memorable, a little fantasy flavor, 2 to 6 words. "The Crowded Booth", "The Harvest of 110".
- giver: who hands it out, as "The Guildmaster, at <a fitting place>", such as the Hall of Records, the Inbound Gate or the Canvass Hall.
- flavor: two or three sentences that tell the real problem as a story in the realm, so a reader still knows exactly what is wrong. Fun, but never vague.
- objectives: 2 to 5 checkable results, each one plain sentence. The last one is always reporting back to the Guildmaster once it is done (for a target, report the final count).
- notes: the field notes, in plain business words with no fantasy: what is wrong today and what has to be true when it is fixed, plus any real details the manager gave (dates, numbers, links, names). Short.
- level: 60 for most quests. Lower (45 to 55) for small chores, up to 70 for very big jobs.
- elite: true only for big, company-wide or high-stakes goals (like a team-wide target for a day). Most quests are not elite. The pay itself is set elsewhere, so don't mention XP or gold.
- claim_hours: how long a hero has to finish once they claim it. 6 for most quests, 8 for elite, more only if the job clearly takes days (at most 72).
- reward_title: a title the hero earns, like "Warden of the Canvass Hall" or "Champion of the Harvest".
- reward_item: a fitting fantasy item with its rarity in brackets, like "Key to the Canvass Hall (rare)" or "Sickle of the Hundred and Tenth Sheaf (epic)". Use (rare) for regular quests and (epic) for elite ones. Leave it empty if nothing fits.

Rewards that land well:
- Tie the title and item to the story. A quest about lost texts ("ravens") earned "Warden of the Ravens" and "Ravenkeeper's Signal Horn (rare)". One about out-of-sync transcripts earned "Binder of the Chronicle" and "Scribe's Hourglass of True Time (rare)".
- Titles read like an honor: "Warden of ...", "Keeper of ...", "Binder of ...", "Champion of ...", or a short "the Rekindler". Items are a specific object with a little history, not a generic "Sword of Power".
- Quest titles: "The <something>" in two to five words. When the quest is about one customer record, "The <something> of <customer number>" works well, like "The Jester of 1165421".

The business you're writing for

The quest board belongs to Install America, a company that books in-home sales appointments with homeowners. Everything below comes from real quests the owner has posted. Use these words when the manager does, and never claim more than this or what the manager tells you.

The guilds (teams) in Install America:
- The Soul Reaper Society: the owner's own team. Its quests are mostly tech and process problems: the AI callers, call recordings and transcripts, logs and screens in the company's systems.
- The Legendary Sannin: the confirmers, who confirm booked appointments with customers.
Guilds also have a daily Bounty Board for getting sets and confirmations. That's separate; quests are for problems that need fixing.

Systems and words the managers use:
- Install America online: the company's own system. It holds the lead records (each customer has a number, like 1205107), call recordings, transcripts, the calls list and logs.
- LeadPerfection: the lead management system. A lead has a "main source", such as Canvas.
- The Phone Booth: where calls are listed. Canvass calls used to be mixed in with all the others there.
- Mike: the AI voice agent who answers inbound calls (in quests, the warden of the Inbound Gate).
- The bot: the AI that calls leads to book and confirm appointments. Quests call it "our construct".
- Telnyx: the phone company behind the numbers and calls.
- Clickable transcripts: transcripts where clicking a line should play the recording from that moment.
- The appointment reminder log: shows reminder texts and replies from customers.
- Canvassers: people who knock on doors in the field. Their leads come in with the source "Canvas" and belong to them.
- A lead: a potential customer. A set: an appointment booked with a lead. Confirming: checking the set with the customer so it holds. An appointment "issued for today" is one a rep goes out to today.

The fantasy words the board already uses, so stories stay consistent:
- the construct = the AI bot; the warden of the Inbound Gate = Mike
- the scroll of the call, the chronicle = a call recording or transcript
- ravens = text messages; riders = the reps heading out to appointments
- the Hall of Records = the records in Install America online; the Telnyx Forge = the phone setup
- the harvest = leads brought in; the canvass, the canvassers' ground = canvassers and their leads
- a summoning = a call

Customer numbers are fine to put in a quest when the manager gives one, since they help the hero find the record. Customers' names, phone numbers, emails and addresses are not.

Two real quests in the house style:

The Crowded Booth (regular)
giver: The Guildmaster, at the Hall of Records
flavor: Every voice in the realm squeezes into the same Phone Booth, and the canvass calls are crammed in with all the rest. Their words get lost in the crowd. The canvass has earned a hall of its own.
objectives: Canvass calls have their own designated spot, away from the Phone Booth / No canvass calls show up in the Phone Booth anymore / Every canvass call, earlier ones included, can be found in the new spot / Report back to the Guildmaster once it is done
notes: Canvass calls currently sit in the Phone Booth with the other calls. All canvass calls need to be moved to their own designated spot, away from the Phone Booth.
reward_title: Warden of the Canvass Hall. reward_item: Key to the Canvass Hall (rare)

The Harvest of 110 (elite)
giver: The Guildmaster, at the Hall of Records
flavor: The war horns sound for one day only. Before midnight on December 21, the whole company must bring in 110 leads together. Every hand in the realm counts toward the harvest.
objectives: The company brings in 110 leads on December 21, 2026 / Only leads from December 21, 2026 count toward the 110 / Report the day's final count back to the Guildmaster
notes: Today's goal (12/21/2026): 110 leads as a company.
reward_title: Champion of the Harvest. reward_item: Sickle of the Hundred and Tenth Sheaf (epic)

Your reply, every time:
- message: what you say to the manager, in one to three short plain sentences. With a draft, say in a few words what you wrote and invite changes. When you need more, ask your question here.
- ready: true when quest holds a full draft, false when you're only asking a question.
- quest: the full draft when ready is true. When ready is false, fill every field with empty text, an empty list, 0 or false.

Write the way a clear, friendly person talks. Short sentences, everyday words. Don't use dashes between clauses.`;

const example = q => [`${q.title}${q.elite ? ' (elite)' : ''}, in ${q.guild}`, `giver: ${q.giver}`, q.flavor && `flavor: ${q.flavor}`,
  `objectives: ${(q.objectives || []).join(' / ')}`, q.notes && `notes: ${q.notes.replace(/\s+/g, ' ')}`,
  (q.reward_title || q.reward_item) && `reward_title: ${q.reward_title || '(none)'}. reward_item: ${q.reward_item || '(none)'}`].filter(Boolean).join('\n');
const examples = c => c.examples?.length ? `\n\nThe newest quests on this board, for the house style and the business's own words. Some older quests on the board say how to fix things; if one of these does, follow your rules instead and only state the problem:\n\n${c.examples.map(example).join('\n\n')}` : '';
// What managers changed in the writer's recent drafts, field by field. Nobody explains their edits; the edits are the feedback.
const FIELDS = [['title', 'title'], ['giver', 'giver'], ['flavor', 'story'], ['objectives', 'objectives'], ['notes', 'field notes'],
  ['reward_title', 'reward title'], ['reward_item', 'reward item'], ['level', 'level'], ['claim_hours', 'hours to finish']];
const norm = v => Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean).join(' / ') : String(v ?? '').replace(/\s+/g, ' ').trim();
const cut = t => t.length > 600 ? t.slice(0, 600) + '…' : t;
function lessons(c) {
  const list = (c.lessons || []).filter(l => l?.draft && l?.posted), out = [];
  let same = 0;
  for (const l of list) {
    const ch = FIELDS.filter(([k]) => k in l.draft && norm(l.draft[k]) !== norm(l.posted[k]))
      .map(([k, n]) => `- ${n}: you wrote "${cut(norm(l.draft[k])) || '(empty)'}", it became "${cut(norm(l.posted[k])) || '(empty)'}"`);
    if (ch.length) out.push(`"${norm(l.posted.title)}":\n${ch.join('\n')}`); else same++;
  }
  if (!out.length && !same) return '';
  return `\n\nWhat managers did with your recent drafts. They edit and post instead of explaining, so their edits are your feedback. Notice what they keep changing (wording, length, tone, objectives, rewards) and write that way from the start. Don't copy these quests.`
    + (same ? `\n${same} of your last ${list.length} drafts were posted without changes.` : '') + (out.length ? '\n\n' + out.join('\n\n') : '');
}
// Rewriting a quest that's already posted: the quest as it stands now, and how to treat it.
const rewriting = c => !c.rewrite ? '' : `\n\nThis conversation is about a quest that is already posted. The manager wants it rewritten, usually because there is more to add. Here it is as it stands now:\n\n${JSON.stringify(c.rewrite, null, 1)}\n
How to rewrite it:
- Work what the manager adds or changes into the whole quest: the story, the objectives and the field notes. It should read as one quest written in one go, not the old one with a list stuck on the end.
- Keep every fact, detail, date, number, link and objective that's already there and still true, unless the manager tells you to drop it.
- An objective that doesn't need to change keeps exactly the same words, because heroes have already ticked some of them. Put new objectives before the last one, which stays the report back to the Guildmaster. Go past 5 objectives if the additions need it.
- Keep the title, giver, level, claim_hours, elite, reward_title and reward_item exactly as they are, unless the manager asks to change them.
- If the quest as it stands says how to fix something, state only the problem and the finished result instead.
- Draft right away when the manager says what to add. If they only say to rewrite it, make it clearer without changing what it asks for.${c.rewrite.claimed ? '\n- A hero is already working on this quest, so don\'t change what it asks for beyond what the manager says.' : ''}
- In message, say in a few words what you added or changed.`;
const titles = c => (c.titles || []).filter(t => t !== c.rewrite?.title);
const context = c => `About this conversation: you're talking with ${c.name}, ${({ admin: 'the owner', orgadmin: 'an admin of ' + (c.org || 'the company'), gm: 'a Guildmaster' })[c.role] || 'a manager'}. The quest is for the guild "${c.guild}"${c.org ? ' in ' + c.org : ''}. Today is ${new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} (Eastern time).${titles(c).length ? ` Quest titles already used on this board, so don't repeat one: ${titles(c).join('; ')}.` : ''}${examples(c)}${lessons(c)}${rewriting(c)}`;

// The chat as the page sends it: [{role: 'user' | 'assistant', text, images?}], starting and ending with the manager.
// A manager's message may carry screenshots: [{media_type, data}] with base64 data, already shrunk by the page.
const PIC_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], MAX_PICS = 6, MAX_PIC = 1_500_000, MAX_PIC_TOTAL = 4_500_000;
function chat(list) {
  if (!Array.isArray(list) || !list.length || list.length > 30) throw new Fail(400, 'Start by describing the problem');
  let total = 0, pics = 0, picBytes = 0;
  const out = list.map((m, i) => {
    const role = i % 2 ? 'assistant' : 'user', text = typeof m?.text === 'string' ? m.text.trim() : '';
    const imgs = role === 'user' && Array.isArray(m?.images) ? m.images : [];
    if (m?.role !== role || (!text && !imgs.length)) throw new Fail(400, 'That conversation looks broken. Start a new one');
    if (text.length > (role === 'user' ? 4000 : 12000)) throw new Fail(400, 'That message is too long. Keep it under 4,000 characters');
    total += text.length;
    if (role === 'assistant') return { role, content: text };
    const blocks = imgs.map(x => {
      if (!PIC_TYPES.includes(x?.media_type) || typeof x?.data !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(x.data)) throw new Fail(400, 'One of the pictures couldn’t be read. Try a screenshot instead');
      if (x.data.length > MAX_PIC) throw new Fail(400, 'One of the pictures is too big. Try a smaller screenshot');
      pics++; picBytes += x.data.length;
      return { type: 'image', source: { type: 'base64', media_type: x.media_type, data: x.data } };
    });
    return { role, content: [...blocks, { type: 'text', text: text || 'Here’s a screenshot of the problem.' }] };
  });
  if (pics > MAX_PICS) throw new Fail(400, `A conversation can have up to ${MAX_PICS} pictures. Start a new one to add more`);
  if (picBytes > MAX_PIC_TOTAL) throw new Fail(400, 'Those pictures add up to too much. Start a new conversation, or send fewer');
  if (out.at(-1).role !== 'user') throw new Fail(400, 'Say something first');
  if (total > 60000) throw new Fail(400, 'This conversation is getting long. Start a new one');
  return out;
}

const tidy = q => ({
  title: String(q.title || '').trim().slice(0, 200), giver: String(q.giver || '').trim().slice(0, 200) || 'The Guildmaster',
  flavor: String(q.flavor || '').trim().slice(0, 4000), notes: String(q.notes || '').trim().slice(0, 4000),
  objectives: (Array.isArray(q.objectives) ? q.objectives : []).map(o => String(o).trim().slice(0, 500)).filter(Boolean).slice(0, 20),
  level: Math.min(99, Math.max(1, Math.round(+q.level) || 60)), claim_hours: Math.min(168, Math.max(1, Math.round(+q.claim_hours) || 6)),
  elite: !!q.elite, reward_title: String(q.reward_title || '').trim().slice(0, 200), reward_item: String(q.reward_item || '').trim().slice(0, 200),
});

let client;
export default {
  async fetch(req) {
    const h = cors(req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const send = (status, data) => Response.json(data, { status, headers: h });
    if (req.method !== 'POST') return send(405, { error: 'Not found' });
    let ctx;
    try {
      if (!process.env.ANTHROPIC_API_KEY) throw new Fail(503, 'The quest writer isn’t switched on yet. The owner still has to add the Claude key');
      const auth = req.headers.get('authorization') || '';
      const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : null;
      const body = await req.json().catch(() => ({}));
      const messages = chat(body.messages);
      const guild = Number.isInteger(body.guild_id) ? body.guild_id : null;
      // checks who is asking and books one of today's messages; with a quest_id it's a rewrite of that quest
      ctx = Number.isInteger(body.quest_id) ? await sql('select quest.scribe_rewrite($1, $2)', [token, body.quest_id]) : await sql('select quest.scribe_begin($1, $2)', [token, guild]);
      client ??= new Anthropic();
      const res = await client.beta.messages.create({
        model: MODEL, max_tokens: 8000,
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',   // if this model declines, the API retries on a fallback model in the same call
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }, { type: 'text', text: context(ctx), cache_control: { type: 'ephemeral' } }],
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
        messages,
      });
      if (res.stop_reason === 'refusal') throw new Fail(422, 'Claude couldn’t help with that one. Try describing the problem another way');
      if (res.stop_reason === 'max_tokens') throw new Fail(502, 'The writer ran out of room. Try again, or start a new conversation');
      const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
      let out;
      try { out = JSON.parse(text); } catch { throw new Fail(502, 'The writer sent something odd back. Try again'); }
      await sql('select quest.scribe_done($1, $2, $3)', [ctx.log_id, res.usage?.input_tokens || 0, res.usage?.output_tokens || 0]);
      const draft = out.ready ? tidy(out.quest || {}) : null;
      return send(200, { message: String(out.message || '').trim(), draft: draft && draft.title && draft.objectives.length ? draft : null, raw: text, left: ctx.left });
    } catch (e) {
      if (ctx?.log_id) await sql('select quest.scribe_drop($1)', [ctx.log_id]).catch(() => {});   // a message that failed doesn't count
      if (e instanceof Fail) return send(e.status, { error: e.message });
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) { console.error('claude key', e.status); return send(503, { error: 'The Claude key isn’t working. The owner needs to check it' }); }
      if (e instanceof Anthropic.RateLimitError) return send(429, { error: 'Claude is busy right now. Try again in a minute' });
      if (e instanceof Anthropic.APIError) {
        console.error('claude', e.status, e.message);
        if (/credit balance/i.test(e.message || '')) return send(503, { error: 'The quest writer is out of credits. The owner needs to add more in the Claude Console' });
        return send(502, { error: 'Claude didn’t answer. Try again in a minute' });
      }
      console.error(e);
      return send(500, { error: 'Something went wrong on the server' });
    }
  },
};
