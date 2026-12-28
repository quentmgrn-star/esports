import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { stageValidator } from "./stages";
import { filesV } from "./files";

// isExample / dataStatus "example" marks placeholder content that captains still need to replace.
export default defineSchema({
  seasons: defineTable({
    label: v.string(), // "2026-27"
    isCurrent: v.boolean(),
  }).index("by_label", ["label"]),

  sports: defineTable({
    slug: v.string(), // "basketball"
    name: v.string(), // "Basketball"
  }).index("by_slug", ["slug"]),

  teams: defineTable({
    slug: v.string(), // "basketball-men"
    sportId: v.id("sports"),
    name: v.string(),
    squad: v.union(v.literal("Men"), v.literal("Women"), v.literal("Mixed"), v.literal("Open")), // "Open" = one squad for everyone
    league: v.optional(v.string()),
    club: v.optional(v.string()), // the team's name in the league table
    captain: v.optional(v.string()),
    coach: v.optional(v.string()), // volunteer coach
    tryout: v.optional(v.string()),
    source: v.optional(v.string()),
    updated: v.optional(v.string()),
    note: v.optional(v.string()),
    dataStatus: v.union(v.literal("real"), v.literal("example")),
  })
    .index("by_slug", ["slug"])
    .index("by_sport", ["sportId"]),

  players: defineTable({
    teamId: v.id("teams"),
    seasonId: v.id("seasons"),
    name: v.string(),
    number: v.optional(v.number()),
    position: v.optional(v.string()),
    programme: v.optional(v.string()),
    isCaptain: v.boolean(),
    stats: v.record(v.string(), v.number()),
    isExample: v.boolean(),
  }).index("by_team_season", ["teamId", "seasonId"]),

  matches: defineTable({
    teamId: v.id("teams"),
    seasonId: v.id("seasons"),
    date: v.string(),
    time: v.optional(v.string()),
    home: v.string(),
    away: v.string(),
    homeScore: v.optional(v.number()),
    awayScore: v.optional(v.number()),
    resultText: v.optional(v.string()), // free-text result, e.g. padel set scores
    venue: v.string(),
    round: v.optional(v.string()),
    isExample: v.boolean(),
  }).index("by_team_season", ["teamId", "seasonId"]),

  standings: defineTable({
    teamId: v.id("teams"),
    seasonId: v.id("seasons"),
    columns: v.array(v.string()),
    rows: v.array(v.object({ team: v.string(), values: v.array(v.number()) })),
    note: v.optional(v.string()),
    source: v.string(),
    updated: v.string(),
  }).index("by_team_season", ["teamId", "seasonId"]),

  alumni: defineTable({
    firstName: v.string(),
    lastName: v.string(),
    nationality: v.optional(v.string()),
    programme: v.string(),
    gradYear: v.number(),
    sports: v.array(v.string()),
    exchange: v.optional(v.string()),
    internship: v.optional(v.string()),
    linkedin: v.optional(v.string()),
    isExample: v.boolean(),
  }).index("by_grad_year", ["gradYear"]),

  // People who run Esade Sports, besides the admins (ADMIN_EMAILS) and the captains table.
  // Roles and who sees what: see convex/roles.ts and the permissions table in README.md.
  // viewer = read-only on everything (Student Council, Eva Morta), added by an admin only.
  members: defineTable({
    confirmEmail: v.optional(v.string()), // confirmation email to the person: "sent" or why not (convex/mail.ts)
    email: v.string(), // lowercase
    name: v.string(),
    // vicecaptain = same access as a captain for their team(s), shown as "Vice-captain"
    role: v.union(v.literal("board"), v.literal("associate"), v.literal("captain"), v.literal("vicecaptain"), v.literal("viewer")),
    // board only: president / vice-president (see everything) or head (of `department`)
    position: v.optional(v.union(v.literal("president"), v.literal("vice-president"), v.literal("head"))),
    department: v.optional(v.string()),
    teams: v.optional(v.array(v.string())),
    note: v.optional(v.string()),
    status: v.union(v.literal("requested"), v.literal("approved"), v.literal("rejected"), v.literal("revoked")),
    requestedAt: v.number(),
    decidedBy: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
  })
    .index("by_email", ["email"])
    .index("by_status", ["status"]),

  // Team information written by the captain (or the Board) in the Hub's Team editor.
  // Public on the team page: about, league + page, venue + address, team contact email.
  // Private (signed-in members who see the team): facility and league contact people.
  teamInfo: defineTable({
    teamId: v.string(),
    about: v.optional(v.string()),
    league: v.optional(v.string()),
    leagueUrl: v.optional(v.string()),
    leagueContactName: v.optional(v.string()),
    leagueContactEmail: v.optional(v.string()),
    leagueContactPhone: v.optional(v.string()),
    venue: v.optional(v.string()),
    venueAddress: v.optional(v.string()),
    venueContactName: v.optional(v.string()),
    venueContactEmail: v.optional(v.string()),
    venueContactPhone: v.optional(v.string()),
    contact: v.optional(v.string()), // team contact email, shown publicly
    updatedBy: v.string(),
    updatedAt: v.number(),
  }).index("by_team", ["teamId"]),

  // Members' chat. channel: "general", "board", "dept:<Department>", "sport:<Sport>" or "dm:<email>|<email>" (Hub direct messages).
  chatMessages: defineTable({
    channel: v.string(),
    authorEmail: v.string(),
    authorName: v.string(),
    authorRole: v.string(), // badge, e.g. "Board · Finance"
    body: v.string(),
    editedAt: v.optional(v.number()),
  }).index("by_channel", ["channel"]),

  // Hub chat: group chats that people create themselves ("New group"). Channel id "room:<_id>".
  // Only its members (emails) can see it or read its messages.
  chatRooms: defineTable({
    name: v.string(),
    members: v.array(v.string()),
    createdBy: v.string(),
  }),

  // Hub chat: when each person last opened a chat (unread badges). channel as above, or "dm:<email>|<email>".
  chatReads: defineTable({
    email: v.string(),
    channel: v.string(),
    at: v.number(),
  }).index("by_email_channel", ["email", "channel"]),

  // Profiles sent from the Alumni corner (no login). Shown on the website only once an admin approves them.
  // email and phone stay private: only admins see them in /admin; the public query never returns them.
  alumniProfiles: defineTable({
    confirmEmail: v.optional(v.string()), // confirmation email to the person: "sent" or why not (convex/mail.ts)
    first: v.string(),
    last: v.string(),
    nationality: v.string(),
    programme: v.string(),
    grad: v.number(),
    sports: v.array(v.string()),
    esadeRole: v.optional(v.string()),
    headline: v.optional(v.string()),
    exUni: v.string(),
    exDomain: v.optional(v.string()),
    exCity: v.string(),
    inCo: v.string(),
    inDomain: v.optional(v.string()),
    inRole: v.string(),
    interns: v.array(v.object({ co: v.string(), role: v.string(), year: v.optional(v.string()), domain: v.optional(v.string()) })),
    assocs: v.array(v.object({ name: v.string(), domain: v.optional(v.string()) })),
    linkedin: v.optional(v.string()),
    photo: v.optional(v.string()), // small JPEG data URL (320 px)
    email: v.string(),
    phone: v.optional(v.string()),
    status: v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected")),
  })
    .index("by_status", ["status"])
    .index("by_email", ["email"]),

  // Try-outs and "join as coach" (open to Esade students and outsiders).
  teamApplications: defineTable({
    confirmEmail: v.optional(v.string()), // confirmation email to the person: "sent" or why not (convex/mail.ts)
    teamSlug: v.string(),
    kind: v.union(v.literal("tryout"), v.literal("coach")),
    firstName: v.string(),
    lastName: v.string(),
    email: v.string(),
    phone: v.string(),
    esadeStudent: v.boolean(),
    programme: v.optional(v.string()),
    level: v.optional(v.string()),
    // "competitive" = try-outs for the league squad, "social" = just for fun (casual sessions, friendlies)
    track: v.optional(v.union(v.literal("competitive"), v.literal("social"))),
    coachingExperience: v.optional(v.string()),
    status: v.string(), // one of TEAM_STATUSES in convex/stages.ts ("New" for older rows)
    statusChangedAt: v.optional(v.number()),
    notes: v.optional(v.string()),
    openedAt: v.optional(v.number()), // first opened in the Hub: no longer counted as a notification
  }).index("by_team", ["teamSlug"]),

  // "Apply to the association" form (associate in a department). Files live in Convex storage.
  associationApplications: defineTable({
    confirmEmail: v.optional(v.string()), // confirmation email to the person: "sent" or why not (convex/mail.ts)
    firstName: v.string(),
    lastName: v.string(),
    email: v.string(),
    phone: v.string(),
    programme: v.string(), // "BBA"
    year: v.string(), // "2nd year"
    linkedin: v.optional(v.string()),
    pref1: v.string(), // department name, e.g. "Finance"
    pref2: v.optional(v.string()),
    motivation: v.string(),
    cvId: v.id("_storage"),
    moreDocs: v.optional(filesV), // other PDFs sent with the CV (cover letter, certificates…)
    videoId: v.optional(v.id("_storage")),
    acceptsRedirect: v.boolean(),
    confirmsAccuracy: v.boolean(),
    // Recruitment pipeline (admin only). Missing on older applications = "applied".
    stage: v.optional(stageValidator),
    stageChangedAt: v.optional(v.number()),
    notes: v.optional(v.string()),
    openedAt: v.optional(v.number()), // first opened in the Hub: no longer counted as a notification
  }),

  partnerInquiries: defineTable({
    confirmEmail: v.optional(v.string()), // confirmation email to the person: "sent" or why not (convex/mail.ts)
    company: v.string(),
    name: v.string(),
    email: v.string(),
    interest: v.string(),
    message: v.optional(v.string()),
    // Partnerships follows up each one in the Hub (missing = new)
    status: v.optional(v.union(v.literal("new"), v.literal("contacted"), v.literal("added"), v.literal("closed"))),
  }),

  // Team captains, added by an admin in /admin. A captain can sign in and sees the contact messages
  // about their teams' sports and the try-out/coach sign-ups for their teams. Team ids: convex/teamList.ts.
  captains: defineTable({
    email: v.string(), // lowercase
    name: v.optional(v.string()),
    teams: v.array(v.string()),
    vice: v.optional(v.array(v.string())), // the teams (among `teams`) where they are vice-captain
  }).index("by_email", ["email"]),

  // Footer "Contact" form. Public insert only (forms.submitContactMessage); read and status changes are admin-only.
  contactMessages: defineTable({
    confirmEmail: v.optional(v.string()), // confirmation email to the person: "sent" or why not (convex/mail.ts)
    topic: v.string(), // one of CONTACT_TOPICS in convex/forms.ts
    name: v.string(),
    email: v.string(),
    subject: v.string(),
    message: v.string(),
    sport: v.optional(v.string()),
    phone: v.optional(v.string()), // E.164, optional
    status: v.union(v.literal("new"), v.literal("read"), v.literal("answered")),
    // Email copy to the captains (sport messages) or admins (general): "sent", "skipped: …" or "failed: …".
    emailStatus: v.optional(v.string()),
    // Replies written from the website (Hub or /admin), emailed to the sender with Resend.
    replies: v.optional(
      v.array(v.object({ text: v.string(), byName: v.string(), byEmail: v.string(), at: v.number(), emailStatus: v.optional(v.string()) })),
    ),
  }).index("by_email", ["email"]),

  // Expenses ledger (Hub). Every decision is kept in history: who, when, and why.
  // Visible per convex/roles.ts: the team's captains, the expense's department, and Finance for the team.
  expenses: defineTable({
    team: v.string(), // team id, convex/teamList.ts
    dept: v.string(), // department the money is for (one of DEPARTMENTS)
    item: v.string(),
    cat: v.string(),
    amount: v.number(), // euros
    date: v.string(), // YYYY-MM-DD, day of the request
    status: v.union(v.literal("requested"), v.literal("validated"), v.literal("paid"), v.literal("rejected")),
    by: v.string(), // "Name (role)"
    byEmail: v.string(),
    link: v.optional(v.string()),
    fileId: v.optional(v.id("_storage")), // older requests: one file
    fileName: v.optional(v.string()),
    files: v.optional(filesV), // several attachments (PDFs, images)
    decidedBy: v.optional(v.string()),
    decidedByEmail: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
    reason: v.optional(v.string()), // required for a rejection
    // Esade's own finance office must accept a request before Finance can validate it.
    esade: v.optional(v.union(v.literal("sent"), v.literal("accepted"), v.literal("refused"))),
    esadeAt: v.optional(v.number()),
    esadeBy: v.optional(v.string()),
    esadeNote: v.optional(v.string()),
    history: v.array(
      v.object({ action: v.string(), by: v.string(), at: v.number(), reason: v.optional(v.string()) }),
    ),
    isExample: v.boolean(),
  })
    .index("by_team", ["team"])
    .index("by_status", ["status"]),

  // Check-up notes: weekly (associates), monthly (heads, Board), semester (everyone).
  checkups: defineTable({
    period: v.union(v.literal("weekly"), v.literal("monthly"), v.literal("semester")),
    key: v.string(), // "2026-W46", "2026-11", "2026-27 S1"
    dept: v.optional(v.string()),
    team: v.optional(v.string()),
    status: v.union(v.literal("ok"), v.literal("issues")),
    note: v.string(),
    by: v.string(),
    byEmail: v.string(),
    at: v.number(),
  }).index("by_period_key", ["period", "key"]),

  // Captains' ideas (friendly, tournament, jerseys, logistics, facilities): the captain suggests,
  // Operations researches and organises, Finance sees what it may cost. Visible per convex/roles.ts.
  ideas: defineTable({
    team: v.string(),
    kind: v.string(),
    text: v.string(),
    // new (captain's idea) → researching (Operations) → awaiting (the captain approves or declines)
    // → approved (Marketing communicates it) → communicated. "planned" is kept for older rows.
    status: v.union(
      v.literal("new"),
      v.literal("researching"),
      v.literal("awaiting"),
      v.literal("approved"),
      v.literal("communicated"),
      v.literal("planned"),
      v.literal("dropped"),
    ),
    origin: v.optional(v.union(v.literal("captain"), v.literal("ops"))),
    concerns: v.optional(v.union(v.literal("budget"), v.literal("team"))), // budget: Finance gets an expense request
    expenseId: v.optional(v.id("expenses")),
    channel: v.optional(v.union(v.literal("media"), v.literal("news"))), // where Marketing communicated it
    comments: v.optional(v.array(v.object({ by: v.string(), at: v.number(), text: v.string() }))),
    opsNote: v.optional(v.string()), // what Operations found: options, dates, estimated cost
    estimate: v.optional(v.number()), // euros
    by: v.string(),
    byEmail: v.string(),
    at: v.number(),
    updatedBy: v.optional(v.string()),
    updatedAt: v.optional(v.number()),
  }).index("by_team", ["team"]),

  // In-app notifications. Addressed to a team's captains and/or a department for a team;
  // who sees one follows convex/roles.ts (canSee). notifSeen: when each person last opened them.
  notifications: defineTable({
    team: v.string(),
    dept: v.optional(v.string()),
    captains: v.optional(v.boolean()),
    title: v.string(),
    body: v.optional(v.string()),
    link: v.optional(v.string()), // Hub route, e.g. "hub-ideas"
    // Set for notifications that are not about a team (e.g. "signed in for the first time"): who may see it,
    // as tokens "top" (admins, President, VPs), "head:<Department>" (that head), "dept:<Department>" (head + associates).
    aud: v.optional(v.array(v.string())),
    by: v.string(),
    byEmail: v.string(),
    at: v.number(),
  }).index("by_at", ["at"]),
  // Team activity feed (convex/activity.ts): what was done on a team, by whom and when. No personal data.
  // "Email not sent" warnings someone marked as handled ("I wrote to them"). key = "<table>:<id>" (convex/admin.ts).
  emailHandled: defineTable({ key: v.string(), by: v.string(), byEmail: v.string(), at: v.number() }).index("by_key", ["key"]),
  activity: defineTable({
    team: v.string(),
    area: v.string(),
    what: v.string(),
    by: v.string(),
    byEmail: v.string(),
    at: v.number(),
  }).index("by_team_at", ["team", "at"]),
  notifSeen: defineTable({ email: v.string(), at: v.number() }).index("by_email", ["email"]),
  // When each member first signed in successfully (convex/notifications.ts recordFirstLogin). One row per email,
  // so the "signed in for the first time" notification goes out once. notified=false: account made before this existed.
  firstLogins: defineTable({ email: v.string(), at: v.number(), notified: v.boolean() }).index("by_email", ["email"]),

  // Next tournament (e.g. Unijess, 29 Jan 2027): one row, edited by admins / President / VPs.
  tournaments: defineTable({
    name: v.string(),
    date: v.string(), // YYYY-MM-DD
    place: v.optional(v.string()),
    deadline: v.optional(v.string()), // YYYY-MM-DD, last day for captains to answer
    updatedBy: v.string(),
    updatedAt: v.number(),
  }),
  // Each roster player's answer for the tournament, kept by the team's captain. Personal data (ID numbers,
  // documents): captain of the team, admins, Board and the read-only viewer only (convex/tournament.ts). Never public.
  tournamentPlayers: defineTable({
    team: v.string(),
    key: v.string(), // "first last" in lower case, matches the roster
    name: v.string(),
    status: v.optional(v.union(v.literal("yes"), v.literal("no"))), // missing = not answered
    idNumber: v.optional(v.string()), // ID / passport for the tournament (defaults to the roster's DNI / NIE)
    files: v.array(
      v.object({ id: v.id("_storage"), name: v.string(), type: v.string(), size: v.number(), by: v.string(), at: v.number() }),
    ),
    history: v.array(v.object({ at: v.number(), by: v.string(), what: v.string() })), // last 30 changes
    updatedBy: v.string(),
    updatedAt: v.number(),
  }).index("by_team", ["team"]),

  // Captains' expenses for the tournament (Hub > Tournament): one row per expense, with proof files (PDF or image).
  // Same visibility as tournamentPlayers: the team's captains, admins, Board and the read-only viewer (convex/tournament.ts).
  tournamentExpenses: defineTable({
    team: v.string(),
    kind: v.string(), // Transport, Accommodation, Food & drinks, Registration fee, Equipment / kit, Other
    date: v.string(), // YYYY-MM-DD
    description: v.optional(v.string()),
    amount: v.number(), // total price in euros
    people: v.optional(v.number()),
    perPerson: v.optional(v.number()), // typed by the captain, or amount / people
    files: v.array(
      v.object({ id: v.id("_storage"), name: v.string(), type: v.string(), size: v.number(), by: v.string(), at: v.number() }),
    ),
    by: v.string(),
    byEmail: v.string(),
    at: v.number(),
  }).index("by_team", ["team"]),

  // Contracts (Hub > Contracts): one per signed agreement, with its PDFs. team empty = whole association.
  // Visibility in convex/contracts.ts (roles.canSee on team + department).
  contracts: defineTable({
    team: v.optional(v.string()),
    dept: v.string(), // one of DEPARTMENTS in convex/roles.ts
    title: v.string(),
    party: v.optional(v.string()), // the other side (sponsor, league, venue...)
    signedOn: v.optional(v.string()), // yyyy-mm-dd
    endsOn: v.optional(v.string()), // yyyy-mm-dd
    notes: v.optional(v.string()),
    files: v.array(
      v.object({ id: v.id("_storage"), name: v.string(), type: v.string(), size: v.number(), by: v.string(), at: v.number() }),
    ),
    by: v.string(),
    byEmail: v.string(),
    at: v.number(),
  }),

  // Photo & video history of each team (Hub > History). Photos in storage, videos as links. convex/media.ts.
  teamMedia: defineTable({
    team: v.string(),
    season: v.string(), // e.g. "2025-26"
    event: v.string(), // e.g. "Spring showcase", "Final vs UB"
    caption: v.optional(v.string()),
    kind: v.union(v.literal("photo"), v.literal("video")),
    fileId: v.optional(v.id("_storage")),
    name: v.optional(v.string()),
    url: v.optional(v.string()),
    by: v.string(),
    byEmail: v.string(),
    at: v.number(),
  }).index("by_team", ["team"]),

  // Team handover: what a team's captain (and its departments) know, so the next team can start from it.
  // One row per team and department. Visibility in convex/handover.ts (roles.canSee). No passwords stored.
  handover: defineTable({
    team: v.string(),
    dept: v.string(), // one of DEPARTMENTS in convex/roles.ts
    notes: v.optional(v.string()),
    contacts: v.array(
      v.object({ name: v.string(), role: v.optional(v.string()), email: v.optional(v.string()), phone: v.optional(v.string()), org: v.optional(v.string()) }),
    ),
    links: v.array(v.object({ label: v.string(), url: v.string() })),
    files: v.array(
      v.object({ id: v.id("_storage"), name: v.string(), type: v.string(), size: v.number(), by: v.string(), at: v.number() }),
    ),
    updatedBy: v.string(),
    updatedAt: v.number(),
  }).index("by_team", ["team"]),

  // Team roster (captain's team sheet). Sensitive personal data: only the team's captain(s),
  // admins, the President and the Vice-presidents can read or change it (convex/rosters.ts). Never public.
  rosters: defineTable({
    team: v.string(),
    players: v.array(
      v.object({
        first: v.string(),
        last: v.string(),
        shirt: v.optional(v.string()), // XS..XXL
        number: v.optional(v.string()),
        idDoc: v.optional(v.string()), // DNI / NIE / passport
        nationality: v.optional(v.string()),
        birth: v.optional(v.string()), // YYYY-MM-DD
        email: v.optional(v.string()),
        phone: v.optional(v.string()), // with country prefix
        program: v.optional(v.string()), // BBA, BAIB, GEL, Masters...
        year: v.optional(v.string()),
        notes: v.optional(v.string()), // allergies, other notes
      }),
    ),
    updatedBy: v.string(),
    updatedAt: v.number(),
  }).index("by_team", ["team"]),

  // Work summaries and comments on department tasks (convex/taskUpdates.ts): department-only.
  taskUpdates: defineTable({
    taskKey: v.string(), // Hub task id, e.g. "fin0" or "n123"
    dept: v.string(), // department name, or "Board"
    kind: v.union(v.literal("summary"), v.literal("comment")),
    text: v.string(),
    link: v.optional(v.string()),
    fileId: v.optional(v.id("_storage")), // older posts: one file
    fileName: v.optional(v.string()),
    fileType: v.optional(v.string()),
    files: v.optional(filesV), // several attachments (PDFs, images)
    by: v.string(),
    byEmail: v.string(),
    at: v.number(),
  }).index("by_task", ["taskKey"]),

  // Main links on the Hub overview, per department (convex/deptLinks.ts).
  deptLinks: defineTable({
    dept: v.string(), // department name
    title: v.string(),
    url: v.string(),
    note: v.optional(v.string()),
    by: v.string(),
    at: v.number(),
  }).index("by_dept", ["dept"]),

  // Shared department tasks (convex/tasks.ts). "Board" = Board-only tasks.
  tasks: defineTable({
    dept: v.string(),
    title: v.string(),
    team: v.optional(v.string()), // optional: a task for one team
    ownerEmail: v.optional(v.string()),
    ownerName: v.optional(v.string()),
    status: v.union(v.literal("todo"), v.literal("doing"), v.literal("done")),
    due: v.optional(v.string()), // YYYY-MM-DD
    by: v.string(),
    at: v.number(),
    updatedAt: v.optional(v.number()),
  }).index("by_dept", ["dept"]),

  // Each team's season budget, set by Finance (convex/budgets.ts). opsShare: % for Operations, the rest for Marketing.
  teamBudgets: defineTable({
    team: v.string(),
    total: v.number(),
    opsShare: v.number(),
    status: v.union(v.literal("draft"), v.literal("review"), v.literal("agreed")),
    note: v.optional(v.string()),
    by: v.string(),
    at: v.number(),
  }).index("by_team", ["team"]),

  // Match results added by captains, Operations or Marketing (convex/results.ts). Public on the team page.
  results: defineTable({
    team: v.string(),
    date: v.string(), // YYYY-MM-DD
    opponent: v.string(),
    side: v.union(v.literal("Home"), v.literal("Away")),
    score: v.optional(v.string()),
    status: v.union(v.literal("Final"), v.literal("Pending"), v.literal("Postponed")),
    competition: v.optional(v.string()),
    by: v.string(),
    byEmail: v.string(),
    at: v.number(),
  }).index("by_team", ["team"]),

  // Partnerships tracker (convex/partners.ts): sponsors and partners, from first contact to signed.
  partners: defineTable({
    company: v.string(),
    contactName: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    team: v.optional(v.string()), // missing = for the whole association
    kind: v.string(), // one of PARTNER_KINDS in convex/partners.ts
    stage: v.union(v.literal("lead"), v.literal("contacted"), v.literal("meeting"), v.literal("proposal"), v.literal("signed"), v.literal("lost")),
    value: v.optional(v.number()), // euros (cash, or estimated value of kit / services)
    nextStep: v.optional(v.string()),
    nextDate: v.optional(v.string()), // YYYY-MM-DD
    notes: v.optional(v.string()),
    ownerEmail: v.optional(v.string()),
    ownerName: v.optional(v.string()),
    inquiryId: v.optional(v.id("partnerInquiries")),
    by: v.string(),
    at: v.number(),
    updatedAt: v.number(),
  }).index("by_stage", ["stage"]),

  // Board goals for a semester: a target and the real number (convex/goals.ts).
  // source "manual": someone types the real number; any other source is counted from the database.
  goals: defineTable({
    term: v.string(), // "2026-27 S1"
    title: v.string(),
    dept: v.optional(v.string()), // department that owns it (missing = Board)
    target: v.number(),
    unit: v.string(), // "people", "€", "matches", "followers"...
    source: v.string(),
    actual: v.optional(v.number()), // manual goals only
    note: v.optional(v.string()),
    by: v.string(),
    at: v.number(),
    updatedAt: v.optional(v.number()),
  }).index("by_term", ["term"]),

  // Extra semesters added with the "+" in the Hub Goals selector (convex/goals.ts addTerm), e.g. "2027-28 S1".
  goalTerms: defineTable({
    term: v.string(),
    by: v.string(),
    at: v.number(),
  }).index("by_term", ["term"]),

  // Password help (convex/passwords.ts). Never stores a password, only who did what and when.
  //   "temporary": an admin / President / VP set a temporary password; mustChange until the person picks their own.
  //   "reset-email": someone asked for a "Forgot password?" link; emailStatus says whether the email went out.
  passwordEvents: defineTable({
    email: v.string(),
    kind: v.union(v.literal("temporary"), v.literal("reset-email")),
    by: v.optional(v.string()),
    at: v.number(),
    mustChange: v.optional(v.boolean()),
    emailStatus: v.optional(v.string()),
  }).index("by_email", ["email"]),
});
