import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { DEPARTMENTS, getAccess, requireAccess, type Access } from "./roles";
import { adminEmails } from "./auth";

import { TEAMS, teamLabel } from "./teamList";

// Hub chat, private like WhatsApp: you only see the group chats you are a MEMBER of, and your own
// direct messages. No role (admin, President, VP, head, Eva Morta) can read other people's chats.
//   "board"          President, vice-presidents and heads of department
//   "captains"       every captain and vice-captain, plus the Board (President, VPs, heads)
//   "dept:<Dept>"    that department's head and its associates
//   "team:<teamId>"  that team's captain(s), vice-captain(s) and the associates assigned to it
//   "dm:<a>|<b>"     direct messages: only the two people in it can read them
// Being an admin (ADMIN_EMAILS) adds no group: admins are in a group only through a real role.

export const member = (a: Access) => a.board || a.assoc.length > 0 || a.teams.length > 0;
const dmId = (x: string, y: string) => "dm:" + [x.toLowerCase(), y.toLowerCase()].sort().join("|");

// What decides group membership, for the signed-in account and for everyone in the member list.
type Roles = { exec: boolean; heads: string[]; assocDepts: string[]; assocTeams: string[] | null; capTeams: string[] };
const rolesOf = (a: Access): Roles => ({
  exec: a.exec,
  heads: a.heads,
  assocDepts: a.assoc.map((x) => x.department),
  assocTeams: a.assoc.flatMap((x) => x.teams),
  capTeams: a.teams,
});
const isBoard = (r: Roles) => r.exec || r.heads.length > 0;
function inGroup(r: Roles, id: string): boolean {
  if (id === "board") return isBoard(r);
  if (id === "captains") return isBoard(r) || r.capTeams.length > 0;
  if (id.startsWith("dept:")) return r.heads.includes(id.slice(5)) || r.assocDepts.includes(id.slice(5));
  if (id.startsWith("team:")) return r.capTeams.includes(id.slice(5)) || (r.assocTeams ?? []).includes(id.slice(5));
  return false;
}
function groups(a: Access) {
  const r = rolesOf(a);
  const all = [
    { id: "board", label: "Board" },
    { id: "captains", label: "Captains" },
    ...DEPARTMENTS.map((d) => ({ id: `dept:${d}`, label: `${d} team` })),
    ...TEAMS.map((t) => ({ id: `team:${t.id}`, label: teamLabel(t.id) })),
  ];
  return all.filter((g) => inGroup(r, g.id));
}

type Person = Roles & { email: string; name: string; role: string; board: boolean };
// Everyone who can chat: approved Board members and associates, captains, plus the admins.
async function everyone(ctx: QueryCtx | MutationCtx): Promise<Person[]> {
  const rows = await ctx.db.query("members").withIndex("by_status", (q) => q.eq("status", "approved")).collect();
  const out = new Map<string, Person>();
  const get = (email: string, name: string): Person =>
    out.get(email) ?? { email, name, role: "", board: false, assocTeams: null, exec: false, heads: [], assocDepts: [], capTeams: [] };
  const add = (p: Person, role: string) => out.set(p.email, { ...p, role: p.role ? `${p.role}, ${role}` : role });
  for (const m of rows) {
    if (m.role !== "board" && m.role !== "associate") continue;
    const p = get(m.email, m.name);
    if (m.role === "associate") {
      p.assocTeams = [...(p.assocTeams ?? []), ...(m.teams ?? [])];
      if (m.department) p.assocDepts = [...p.assocDepts, m.department];
      add(p, `${m.department ?? ""} associate`.trim());
    } else {
      p.board = true;
      if (m.position === "president" || m.position === "vice-president") p.exec = true;
      else if (m.department) p.heads = [...p.heads, m.department];
      add(p, m.position === "president" ? "President" : m.position === "vice-president" ? "Vice-president" : `Head of ${m.department ?? ""}`.trim());
    }
  }
  for (const c of await ctx.db.query("captains").collect()) {
    if (!c.teams.length) continue;
    const p = get(c.email, c.name || rows.find((m) => m.email === c.email)?.name || c.email);
    p.capTeams = c.teams;
    const vice = c.vice ?? [];
    const cap = c.teams.filter((t) => !vice.includes(t));
    if (cap.length) add(p, `Captain · ${cap.map(teamLabel).join(", ")}`);
    if (vice.length) add(p, `Vice-captain · ${vice.map(teamLabel).join(", ")}`);
  }
  for (const e of adminEmails()) {
    const p = get(e, e);
    p.board = true;
    out.set(e, p.role ? { ...p, role: `Admin, ${p.role}` } : { ...p, role: "Admin" });
  }
  return [...out.values()];
}
const teamsOf = (p: Person) => p.assocTeams ?? [];

// Who may START a direct message with whom (same answer both ways):
//   the Board and admins write to everyone; associates write to each other;
//   a captain writes to the associates assigned to one of their teams (and to the Board).
// Writing to someone never lets you read anyone else's conversation.
function allowed(a: Access, p: Person): boolean {
  if (p.email === a.email) return false;
  if (a.board || p.board) return true;
  const aAssoc = a.assoc.flatMap((x) => x.teams);
  if (a.assoc.length && p.assocTeams) return true;
  if (a.assoc.length && p.capTeams.some((t) => aAssoc.includes(t))) return true;
  if (a.teams.length && teamsOf(p).some((t) => a.teams.includes(t))) return true;
  return false;
}

// The people this account may message, with only what the chat needs (name, email, role).
export async function contacts(ctx: QueryCtx | MutationCtx, a: Access) {
  if (!member(a)) return [];
  return (await everyone(ctx)).filter((p) => allowed(a, p)).map((p) => ({ email: p.email, name: p.name, role: p.role }));
}

// The other person of a direct message, or null when this account is not one of the two.
function otherOf(a: Access, channel: string): string | null {
  const pair = channel.slice(3).split("|");
  if (pair.length !== 2 || pair[0] === pair[1] || !pair.includes(a.email)) return null;
  return pair[0] === a.email ? pair[1] : pair[0];
}

// Reading: a group you are a member of, or a direct message you are one of the two people in.
async function canRead(ctx: QueryCtx | MutationCtx, a: Access, channel: string): Promise<boolean> {
  if (!member(a)) return false;
  if (channel.startsWith("dm:")) return otherOf(a, channel) !== null;
  return groups(a).some((g) => g.id === channel);
}
// Writing: as reading, and for a direct message the other person must still be someone you may message.
export async function canUse(ctx: QueryCtx | MutationCtx, a: Access, channel: string): Promise<boolean> {
  if (!(await canRead(ctx, a, channel))) return false;
  if (!channel.startsWith("dm:")) return true;
  const other = otherOf(a, channel);
  return (await contacts(ctx, a)).some((p) => p.email === other);
}

export { dmId };

async function summary(ctx: QueryCtx, email: string, channel: string) {
  const last = await ctx.db.query("chatMessages").withIndex("by_channel", (q) => q.eq("channel", channel)).order("desc").first();
  if (!last) return { lastAt: 0, lastText: "", lastBy: "", unread: 0 };
  const read = await ctx.db.query("chatReads").withIndex("by_email_channel", (q) => q.eq("email", email).eq("channel", channel)).unique();
  const since = read?.at ?? 0;
  const fresh = await ctx.db
    .query("chatMessages")
    .withIndex("by_channel", (q) => q.eq("channel", channel).gt("_creationTime", since))
    .take(100);
  return { lastAt: last._creationTime, lastText: last.body.slice(0, 80), lastBy: last.authorName, unread: fresh.filter((m) => m.authorEmail !== email).length };
}

// The chat list: the group chats this account is a member of (with their members), its own direct
// messages that already have messages, and the people it may start a direct message with.
export const overview = query({
  args: {},
  handler: async (ctx) => {
    const a = await getAccess(ctx);
    if (!a || !member(a)) return null;
    const ppl = await everyone(ctx);
    const gs = await Promise.all(
      groups(a).map(async (g) => ({
        ...g,
        members: ppl.filter((p) => inGroup(p, g.id)).map((p) => ({ name: p.name, role: p.role, me: p.email === a.email })).sort((x, y) => x.name.localeCompare(y.name)),
        ...(await summary(ctx, a.email, g.id)),
      })),
    );
    const may = ppl.filter((p) => allowed(a, p));
    // Own direct messages, found from this account's own messages and read marks (never anyone else's).
    const mineIds = new Set(may.map((p) => dmId(a.email, p.email)));
    for (const r of await ctx.db.query("chatReads").withIndex("by_email_channel", (q) => q.eq("email", a.email)).collect())
      if (r.channel.startsWith("dm:") && otherOf(a, r.channel)) mineIds.add(r.channel);
    const byEmail = new Map(ppl.map((p) => [p.email, p]));
    const dms = (
      await Promise.all(
        [...mineIds].map(async (id) => {
          const other = otherOf(a, id)!;
          const p = byEmail.get(other);
          return { id, email: other, name: p?.name ?? other, role: p?.role ?? "No longer in the association", canWrite: may.some((x) => x.email === other), ...(await summary(ctx, a.email, id)) };
        }),
      )
    ).filter((d) => d.lastAt > 0);
    const people = may.map((p) => ({ id: dmId(a.email, p.email), email: p.email, name: p.name, role: p.role })).sort((x, y) => x.name.localeCompare(y.name));
    return { me: a.email, groups: gs, dms, people };
  },
});

export const messages = query({
  args: { channel: v.string() },
  handler: async (ctx, { channel }) => {
    const a = await getAccess(ctx);
    if (!a || !(await canRead(ctx, a, channel))) return null;
    const rows = await ctx.db.query("chatMessages").withIndex("by_channel", (q) => q.eq("channel", channel)).order("desc").take(200);
    return rows.reverse().map((m) => ({ id: m._id, at: m._creationTime, name: m.authorName, role: m.authorRole, body: m.body, mine: m.authorEmail === a.email }));
  },
});

export const send = mutation({
  args: { channel: v.string(), body: v.string() },
  handler: async (ctx, { channel, body }) => {
    const a = await requireAccess(ctx);
    if (!(await canUse(ctx, a, channel))) throw new ConvexError("You don't have access to this chat.");
    const text = body.trim().slice(0, 2000);
    if (!text) throw new ConvexError("Write a message first.");
    await ctx.db.insert("chatMessages", { channel, authorEmail: a.email, authorName: a.name || a.email, authorRole: a.label, body: text });
    await markReadFor(ctx, a.email, channel);
  },
});

async function markReadFor(ctx: MutationCtx, email: string, channel: string) {
  const row = await ctx.db.query("chatReads").withIndex("by_email_channel", (q) => q.eq("email", email).eq("channel", channel)).unique();
  if (row) await ctx.db.patch(row._id, { at: Date.now() });
  else await ctx.db.insert("chatReads", { email, channel, at: Date.now() });
}

export const markRead = mutation({
  args: { channel: v.string() },
  handler: async (ctx, { channel }) => {
    const a = await getAccess(ctx);
    if (!a || !(await canRead(ctx, a, channel))) return;
    await markReadFor(ctx, a.email, channel);
  },
});
