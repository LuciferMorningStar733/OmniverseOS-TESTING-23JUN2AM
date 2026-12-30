import {requestBrowserDestination} from "./browserSession";
import {getAuthToken,taskBoardApi,calendarBoardApi} from "./api";
import {normalizeTaskBoard,createReceipt as taskReceipt,moveReceipt,operationId} from "./taskBoardEvidence";
import {localDateKey,ordinal,validTime,createReceipt as calendarReceipt} from "./calendarEvidence";

// ── URL map ────────────────────────────────────────────────────────────────
const URL_MAP = {
  youtube:          "https://www.youtube.com",
  gmail:            "https://mail.google.com",
  google:           "https://www.google.com",
  github:           "https://github.com",
  reddit:           "https://www.reddit.com",
  twitter:          "https://www.twitter.com",
  x:                "https://www.x.com",
  telegram:         "https://web.telegram.org",
  nebula:           "https://discord.com/app",
  netflix:          "https://www.netflix.com",
  spotify:          "https://open.spotify.com",
  wikipedia:        "https://en.wikipedia.org",
  amazon:           "https://www.amazon.com",
  weather:          "https://www.google.com/search?q=weather+today",
  news:             "https://news.google.com",
  maps:             "https://maps.google.com",
  instagram:        "https://www.instagram.com",
  linkedin:         "https://www.linkedin.com",
  notion:           "https://www.notion.so",
  figma:            "https://www.figma.com",
  stackoverflow:    "https://stackoverflow.com",
  mdn:              "https://developer.mozilla.org",
  producthunt:      "https://www.producthunt.com",
  hackernews:       "https://news.ycombinator.com",
  twitch:           "https://www.twitch.tv",
  tiktok:           "https://www.tiktok.com",
  pinterest:        "https://www.pinterest.com",
  drive:            "https://drive.google.com",
  // multi-word aliases
  "mdn docs":          "https://developer.mozilla.org",
  "stack overflow":    "https://stackoverflow.com",
  "hacker news":       "https://news.ycombinator.com",
  "google maps":       "https://maps.google.com",
  "google drive":      "https://drive.google.com",
  "speech api":        "https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API",
  "web speech api":    "https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API",
};

// ── Internal app ID map ────────────────────────────────────────────────────
const INTERNAL_APP_MAP = {
  "ai chat":        "chat",
  "chat":           "chat",
  "cortex":         "chat",
  "assistant":      "chat",
  "ai assistant":   "chat",
  "notes":          "notes",
  "note":           "notes",
  "tasks":          "tasks",
  "task":           "tasks",
  "task board":     "tasks",
  "kanban":         "tasks",
  "todo":           "tasks",
  "to do":          "tasks",
  "to-do":          "tasks",
  "roadmap":        "tasks",
  "calendar":       "calendar",
  "schedule":       "calendar",
  "events":         "calendar",
  "agenda":         "calendar",
  "files":          "files",
  "file manager":   "files",
  "file explorer":  "files",
  "music":          "music",
  "music player":   "music",
  "videos":         "videos",
  "video player":   "videos",
  "browser":        "browser",
  "web browser":    "browser",
  "web":            "browser",
  "internet":       "browser",
  "settings":       "settings",
  "setting":        "settings",
  "preferences":    "settings",
  "dashboard":      "dashboard",
  "home":           "dashboard",
  "desktop":        "dashboard",
  "main screen":    "dashboard",
  "analytics":      "analytics",
  "finance":        "finance",
  "money":          "finance",
  "wallet":         "finance",
  "code":           "code",
  "code editor":    "code",
  "editor":         "code",
  "image":          "image",
  "image gen":      "image",
  "image generator":"image",
  "ai image":       "image",
  "voice":          "voice",
  "voice assistant":"voice",
  "memory":         "memory",
  "clipboard":      "clipboard",
  "watchlist":      "watchlist",
  "watch list":     "watchlist",
  "nebula":         "nebula",
  "nebula chat":    "nebula",
  "weather":        "browser",
};

// ── Search engine builders ─────────────────────────────────────────────────
const SEARCH_ENGINES = {
  google:        (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  youtube:       (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
  github:        (q) => `https://github.com/search?q=${encodeURIComponent(q)}`,
  reddit:        (q) => `https://www.reddit.com/search?q=${encodeURIComponent(q)}`,
  wikipedia:     (q) => `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(q)}`,
  amazon:        (q) => `https://www.amazon.com/s?k=${encodeURIComponent(q)}`,
  stackoverflow: (q) => `https://stackoverflow.com/search?q=${encodeURIComponent(q)}`,
  twitter:       (q) => `https://www.twitter.com/search?q=${encodeURIComponent(q)}`,
  x:             (q) => `https://www.x.com/search?q=${encodeURIComponent(q)}`,
  twitch:        (q) => `https://www.twitch.tv/search?term=${encodeURIComponent(q)}`,
  mdn:           (q) => `https://developer.mozilla.org/en-US/search?q=${encodeURIComponent(q)}`,
  "stack overflow": (q) => `https://stackoverflow.com/search?q=${encodeURIComponent(q)}`,
};

// Maps a URL's domain to a SEARCH_ENGINES key for context-aware search
const DOMAIN_TO_ENGINE = {
  "youtube.com":              "youtube",
  "github.com":               "github",
  "reddit.com":               "reddit",
  "en.wikipedia.org":         "wikipedia",
  "amazon.com":               "amazon",
  "stackoverflow.com":        "stackoverflow",
  "twitter.com":              "twitter",
  "x.com":                    "x",
  "twitch.tv":                "twitch",
  "developer.mozilla.org":    "mdn",
};

function engineFromUrl(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return DOMAIN_TO_ENGINE[host] || "google";
  } catch { return "google"; }
}

// ── Date & time parsers ────────────────────────────────────────────────────
const MONTHS = {
  january: 0, jan: 0,
  february: 1, feb: 1,
  march: 2, mar: 2,
  april: 3, apr: 3,
  may: 4,
  june: 5, jun: 5,
  july: 6, jul: 6,
  august: 7, aug: 7,
  september: 8, sep: 8, sept: 8,
  october: 9, oct: 9,
  november: 10, nov: 10,
  december: 11, dec: 11,
};

// Dates are civil days in the user's local calendar, never UTC slices of
// local midnight. Ambiguous numeric dates and JavaScript rollover are rejected.
export function parseDateString(str,now=new Date()) {
  if(typeof str!=="string"||!str.trim()||!Number.isFinite(now.getTime()))return null;
  const s=str.toLowerCase().trim(),today=localDateKey(now),day=ordinal(today);
  if(day===null)return null;
  if(ordinal(s)!==null)return s;
  const relative={"today":0,"yesterday":-1,"tomorrow":1,"next week":7};
  let delta=Object.prototype.hasOwnProperty.call(relative,s)?relative[s]:null;
  if(delta===null&&s.startsWith("next ")){
    const weekdays=["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
    const next=weekdays.indexOf(s.slice(5).trim());
    if(next>=0)delta=(next-now.getDay()+7)%7||7;
  }
  if(delta!==null){
    const key=new Date((day+delta)*86400000).toISOString().slice(0,10);
    return ordinal(key)!==null?key:null;
  }
  const mD=s.match(/^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s+(\d{4}))?$/);
  const dM=s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:\s+(\d{4}))?$/);
  if(!mD&&!dM)return null;
  const month=mD?mD[1]:dM[2],date=mD?mD[2]:dM[1],year=(mD||dM)[3]||today.slice(0,4);
  if(!Object.prototype.hasOwnProperty.call(MONTHS,month))return null;
  const key=year+"-"+String(MONTHS[month]+1).padStart(2,"0")+"-"+date.padStart(2,"0");
  return ordinal(key)!==null?key:null;
}

export function parseTimeString(str) {
  if(str===undefined)return "09:00"; // explicitly omitted, not invalid input
  if(typeof str!=="string")return null;
  const m=str.toLowerCase().trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if(!m)return null;
  let h=Number(m[1]);const min=Number(m[2]||0);
  if(min>59||(m[3]?(h<1||h>12):h>23))return null;
  if(m[3])h=h%12+(m[3]==="pm"?12:0);
  const value=String(h).padStart(2,"0")+":"+String(min).padStart(2,"0");
  return validTime(value)?value:null;
}

const validTitle=(title,max=500)=>typeof title==="string"&&title.length<=max&&!!title.trim();
function recordTitle(raw){
  if(typeof raw!=="string")return null;
  const s=raw.trim();
  const quoted=s.match(/^(?:"([^"]+)"|'([^']+)'|“([^”]+)”|‘([^’]+)’)\s*[.!]?$/s);
  if(quoted)return quoted.slice(1).find(v=>v!==undefined).trim();
  if(/^(?:"|'|“|‘)/.test(s)||/\b(?:and\s+then|then|and)\s+(?:create|add|delete|remove|open|complete|cancel)\b/i.test(s))return null;
  return s.replace(/[.!]$/,"").trim();
}
function explicitRecordCommand(text){
  let rest=text.trim().replace(/^(?:please\s+|cortex[, :]\s*)+/i,"");
  const actions=[];
  const prefix=rest.match(/^(?:open|launch|bring up|show me)\s+(?:the\s+)?([a-z ]+?)\s*(?:[,;]\s*|\s+(?:and\s+then|and|then)\s+)(?:please\s+)?/i);
  if(prefix&&INTERNAL_APP_MAP[prefix[1].toLowerCase()]){
    actions.push({type:"open_app",appId:INTERNAL_APP_MAP[prefix[1].toLowerCase()],label:prefix[1].toLowerCase()});
    rest=rest.slice(prefix[0].length).trim();
  }
  const event=rest.match(/^add\s+(.+?)\s+as\s+(.+)$/is);
  if(event){
    const dateTime=event[1].match(/^(.+?)\s+at\s+(.+)$/is);
    const date=parseDateString(dateTime?dateTime[1]:event[1]);
    const time=parseTimeString(dateTime?dateTime[2]:undefined);
    const title=recordTitle(event[2]);
    if(!date||!time||!validTitle(title)){
      actions.push({type:"invalid_event",label:"Calendar event",reason:!date?"Specify a valid local calendar date.":!time?"Specify a valid time.":"Specify one event title."});
    }else actions.push({type:"add_event",title,date,time,label:`Event: ${title}`});
    return actions;
  }
  const mark=rest.match(/^(?:mark|set)\s+(?:the\s+)?(?:task\s+)?(.+?)\s+(?:as\s+)?(?:complete|done|finished)[.!]?$/is)
    ||rest.match(/^(?:complete|finish|check off)\s+(?:the\s+)?(?:task\s+)?(.+)$/is);
  if(mark){
    const title=recordTitle(mark[1]);
    // Do not infer a task from malformed or compound instructions.
    if(validTitle(title))actions.push({type:"complete_task",title,label:`Done: ${title}`});
    return actions;
  }
  const deletion=rest.match(/^(?:delete|remove|cancel)\s+(?:the\s+)?(task|event)\s+(.+)$/is)
    ||rest.match(/^(?:delete|remove|cancel)\s+(?:the\s+)?(.+?)\s+from\s+(?:my\s+|the\s+)?(tasks?|todo|roadmap|calendar|schedule|events?)[.!]?$/is);
  if(deletion){
    const first=/^(task|event)$/i.test(deletion[1]);
    const kind=(first?deletion[1]:deletion[2]).toLowerCase();
    const eventKind=/^(event|events|calendar|schedule)$/.test(kind);
    const title=recordTitle(first?deletion[2]:deletion[1]);
    if(validTitle(title))actions.push({type:eventKind?"delete_event":"delete_task",title,label:`Review deletion: ${title}`});
    return actions;
  }
  return null;
}

// ── Extract actions from a single normalised segment ───────────────────────
function extractFromSegment(seg, context = {}) {
  const s   = seg.toLowerCase().trim();
  const actions = [];

  // Helper: resolve a target string against internal app map or URL map
  const resolveTarget = (target) => {
    const t = target.trim().replace(/\s+/g, " ");
    if (INTERNAL_APP_MAP[t]) return { type: "open_app", appId: INTERNAL_APP_MAP[t], label: t };
    for (const [key, url] of Object.entries(URL_MAP)) {
      if (t === key || t.startsWith(key + " ") || t.endsWith(" " + key) || t.includes(key)) {
        return { type: "open_url", url, label: key };
      }
    }
    return null;
  };

  // ── OPEN ──────────────────────────────────────────────────────────────────
  const openM = s.match(/(?:open|launch|go to|start|show me|bring up|navigate to)\s+(?:the\s+)?(.+?)(?:\s*$|\s*,|\s+and\b|\s+then\b)/);
  if (openM) {
    const resolved = resolveTarget(openM[1]);
    if (resolved) actions.push(resolved);
  }

  // ── CLOSE ─────────────────────────────────────────────────────────────────
  const closeM = s.match(/(?:close|exit|quit|hide|kill)\s+(?:the\s+)?(.+?)(?:\s*$|\s*,|\s+and\b|\s+then\b)/);
  if (closeM) {
    const t = closeM[1].trim().replace(/\s+/g, " ");
    if (INTERNAL_APP_MAP[t]) {
      actions.push({ type: "close_app", appId: INTERNAL_APP_MAP[t], label: t });
    }
  }

  // ── MINIMIZE ──────────────────────────────────────────────────────────────
  const minM = s.match(/(?:minimize|minimise|collapse|hide in taskbar)\s+(?:the\s+)?(.+?)(?:\s*$|\s*,|\s+and\b|\s+then\b)/);
  if (minM) {
    const t = minM[1].trim().replace(/\s+/g, " ");
    if (INTERNAL_APP_MAP[t]) {
      actions.push({ type: "minimize_app", appId: INTERNAL_APP_MAP[t], label: t });
    }
  }

  // ── FOCUS / SWITCH TO ─────────────────────────────────────────────────────
  const focusM = s.match(/(?:switch to|focus|activate|return to|jump to)\s+(?:the\s+)?(.+?)(?:\s*$|\s*,|\s+and\b|\s+then\b)/);
  if (focusM) {
    const t = focusM[1].trim().replace(/\s+/g, " ");
    if (INTERNAL_APP_MAP[t]) {
      actions.push({ type: "focus_app", appId: INTERNAL_APP_MAP[t], label: t });
    }
  }

  // ── SEARCH ────────────────────────────────────────────────────────────────
  // "search youtube for Family Guy" / "search YouTube Family Guy"
  const sm1 = s.match(/search\s+([a-z ]+?)\s+(?:for\s+)?(.+?)(?:\s*$)/);
  // "search for X on YouTube" / "look up X" / "find X on github"
  const sm2 = s.match(/(?:search\s+(?:for\s+)?|look up\s+|find\s+)(.+?)(?:\s+on\s+([a-z ]+?))?(?:\s*$)/);
  // "play Family Guy on YouTube"
  const pm  = s.match(/play\s+(.+?)\s+(?:on\s+)?(?:youtube|videos?)(?:\s*$)/);

  if (sm1 && SEARCH_ENGINES[sm1[1].toLowerCase().trim()]) {
    const eng = sm1[1].toLowerCase().trim();
    const q   = sm1[2].trim();
    actions.push({ type: "open_url", url: SEARCH_ENGINES[eng](q), label: `Search ${eng}: ${q}` });
  } else if (sm2) {
    const q   = sm2[1].trim();
    const eng = sm2[2]?.toLowerCase().trim();
    const builder = (eng && SEARCH_ENGINES[eng]) ? SEARCH_ENGINES[eng]
      : (context.lastUrl ? (SEARCH_ENGINES[engineFromUrl(context.lastUrl)] || SEARCH_ENGINES.google)
      : SEARCH_ENGINES.google);
    actions.push({ type: "open_url", url: builder(q), label: `Search: ${q}` });
  }
  if (pm) {
    actions.push({ type: "open_url", url: SEARCH_ENGINES.youtube(pm[1].trim()), label: `Play: ${pm[1]}` });
  }

  return actions;
}

// A task title is data, not another instruction. Recognise explicit creation
// before general command splitting so punctuation, conjunctions and case in
// the title/description survive, and only one creation is emitted.
function explicitTaskCreation(text) {
  let rest = text.trim().replace(/^(?:please\s+|cortex[, :]\s*)+/i, "");
  const actions = [];
  // An optional explicit app-open command may precede task creation.
  const prefix = rest.match(/^(?:open|launch|bring up|show me)\s+(?:the\s+)?([a-z ]+?)\s*(?:[,;]\s*|\s+(?:and\s+then|and|then)\s+)(?:please\s+)?/i);
  if (prefix) {
    const appId = INTERNAL_APP_MAP[prefix[1].toLowerCase()];
    if (appId) {
      actions.push({ type: "open_app", appId, label: prefix[1].toLowerCase() });
      rest = rest.slice(prefix[0].length).trim();
    }
  }
  const create = rest.match(/^(?:create|new)\s+(?:(?:exactly\s+one|one|a|new|single|harmless|named)\s+)*(?:task|todo|to-do)\s*(?:(?:named|called|titled|with\s+title|title)\s*[:=]?\s*)?(.+)$/i);
  const add = rest.match(/^add\s+(.+?)\s+to\s+(?:(?:my|the)\s+)?(?:todo|tasks?|to-do|to do|roadmap|task list|omniverseos\s+(?:todo|roadmap|tasks?))(?:\s+list)?\s*[.!]?$/i);
  if (!create && !add) return null;
  let titlePart = (create ? create[1] : add[1]).trim();
  let title = "", description = "";
  // Accept double, single or typographic quotes; do not split on punctuation
  // or words inside the quoted value. Refuse ambiguous extra instructions.
  const quoted = titlePart.match(/^(?:"([^"]+)"|'([^']+)'|“([^”]+)”|‘([^’]+)’)(.*)$/s);
  if (quoted) {
    title = (quoted[1] || quoted[2] || quoted[3] || quoted[4]).trim();
    const tail = quoted[5].trim().replace(/^[,;]\s*/, "");
    if (tail && !/^[.!]$/.test(tail)) {
      const d = tail.match(/^(?:with\s+(?:a\s+)?description|description)\s*(?:of\s+|[:=]\s*)?(?:"([^"]*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’)\s*[.!]?$/is);
      if (!d) return actions; // ambiguous: no unintended creation
      description = d.slice(1).find(v => v !== undefined) || "";
    }
  } else {
    // Unquoted titles are supported as in the original explicit commands.
    // A separate description is only recognised when labelled.
    const d = titlePart.match(/^(.+?)\s+(?:with\s+(?:a\s+)?description|description\s*:)\s*[:=]?\s*(.+)$/is);
    if (d) { title = d[1].trim(); description = d[2].trim(); }
    else title = titlePart.replace(/[.!]$/, "").trim();
    if (/\b(?:and\s+then|then\s+(?:create|delete|open|remove)|and\s+(?:create|delete|remove))\b/i.test(title)) return actions;
    if (/^(?:"|'|“|‘)/.test(title)) return actions;
  }
  if (!title || title.length > 300 || description.length > 4000) return actions;
  actions.push({type:"add_task",title,description,label:`Task: ${title}`});
  return actions;
}

// ── Public: parse full text into ordered action list ──────────────────────
export function parseActions(text, context = {}) {
  if (!text?.trim()) return [];
  const explicit = explicitTaskCreation(text);
  if (explicit !== null) return explicit;
  const record = explicitRecordCommand(text);
  if(record!==null)return record;

  // Pronoun resolution using session context
  let resolved = text;
  if (context.lastUrl && /\b(it|that|there|this)\b/i.test(text)) {
    try {
      const host = new URL(context.lastUrl).hostname.replace(/^www\./, "");
      resolved = resolved.replace(/\b(it|that|there|this)\b/gi, host);
    } catch { /* ignore */ }
  }

  // Split on natural conjunctions / sequencers
  const segments = resolved
    .replace(/[.!?]+/g, " . ")
    .split(/\band\b|\bthen\b|\balso\b|\bafter that\b|\bnext\b|\bfirst\b/i)
    .map(s => s.replace(/^\s*[.,]\s*/, "").trim())
    .filter(Boolean);

  const all = [];
  for (const seg of segments) all.push(...extractFromSegment(seg, context));
  // Full sentence pass catches cross-segment patterns
  all.push(...extractFromSegment(resolved, context));

  // Deduplicate by serialised key
  const seen = new Set();
  return all.filter(a => {
    const k = JSON.stringify(a);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ── Public: human-readable summary of executed actions ────────────────────
export function buildActionSummary(results) {
  const ok = results.filter(r => r.success);
  if (!ok.length) return null;

  return ok.map(r => {
    const a = r.action;
    switch (a.type) {
      case "open_app":      return `requested opening ${a.label || a.appId}`;
      case "open_url":      return `prepared a browser destination for review`;
      case "close_app":     return `closed ${a.label || a.appId}`;
      case "minimize_app":  return `minimized ${a.label || a.appId}`;
      case "focus_app":     return `switched to ${a.label || a.appId}`;
      case "add_task":      return `added task "${a.title}"`;
      case "complete_task": return r.already ? `"${a.title}" was already done` : `marked "${a.title}" as done`;
      case "delete_task":   return `deleted task "${a.title}"`;
      case "add_event": {
        const timeStr = a.time ? ` at ${a.time}` : "";
        return `added event "${a.title}" on ${a.date}${timeStr}`;
      }
      case "delete_event":  return `deleted event "${a.title}"`;
      default:              return a.type.replace(/_/g, " ");
    }
  }).join(", ");
}

// ── Public: execute a list of actions ─────────────────────────────────────
// A chat, voice turn or command palette can overlap. Do not issue another
// write while a previous workspace batch remains in flight.
let workspaceRequest=null;
export async function executeActions(actions, osContext = {}) {
  const { openApp, closeWindow, focusWindow, minimize, windows = [] } = osContext;
  const results = [];
  const scope=getAuthToken(),ctrl=new AbortController();
  const invalidate=event=>{
    // A cross-tab A→B→A can queue storage notifications before the current
    // tab handles them. Treat any observed identity transition as stale,
    // even when the token has already returned to the original value.
    const storageChanged=event?.type==="storage"&&
      (event.key===null||(event.key==="omniverse_token"&&event.oldValue!==event.newValue));
    if(storageChanged||getAuthToken()!==scope){
      ctrl.abort();
      if(workspaceRequest===ctrl)workspaceRequest=null;
    }
  };
  const current=()=>!!scope&&!ctrl.signal.aborted&&getAuthToken()===scope;
  window.addEventListener("omniverse:auth-changed",invalidate);
  window.addEventListener("storage",invalidate);
  const workspaceTypes=new Set(["add_task","complete_task","add_event","delete_task","delete_event"]);
  const fail=(action,error)=>results.push({action:{...action,label:`${action.label||action.type} — ${error}`},success:false,error});
  const changed=(name)=>{if(current())window.dispatchEvent(new CustomEvent(`cortex:${name}-changed`));};
  try {
  for (const action of actions) {
    try {
      if(workspaceTypes.has(action.type)){
        if(!scope){fail(action,"Sign in to use workspace actions.");continue;}
        if(!current()){fail(action,"Workspace changed; action not confirmed.");continue;}
        if(workspaceRequest&&workspaceRequest!==ctrl){fail(action,"Another workspace action is in progress.");continue;}
        workspaceRequest=ctrl;
      }
      switch (action.type) {

        // ── Open app ────────────────────────────────────────────────────────
        case "open_app":
          if (!openApp) {
            results.push({ action, success: false, error: "Window manager unavailable" });
            break;
          }
          openApp(action.appId);
          results.push({ action, success: true, requested: true });
          break;

        // ── Open URL in browser app ──────────────────────────────────────
        case "open_url":
          if(!current()||!openApp||!requestBrowserDestination(action.url)){
            fail(action,"Browser destination could not be prepared for review.");break;
          }
          openApp("browser");
          results.push({ action:{...action,label:"Browser destination awaiting review"}, success: true, requested: true });
          break;

        // ── Close app ────────────────────────────────────────────────────
        case "close_app": {
          const win = windows.find(w => w.app === action.appId);
          if (win && closeWindow) {
            closeWindow(win.id);
            results.push({ action, success: true });
          } else {
            results.push({ action, success: false, error: `${action.appId} is not open` });
          }
          break;
        }

        // ── Minimize app ─────────────────────────────────────────────────
        case "minimize_app": {
          const win = windows.find(w => w.app === action.appId && !w.minimized);
          if (win && minimize) {
            minimize(win.id);
            results.push({ action, success: true });
          } else {
            results.push({ action, success: false, error: `${action.appId} is not open or already minimized` });
          }
          break;
        }

        // ── Focus / switch to app ────────────────────────────────────────
        case "focus_app": {
          const win = windows.find(w => w.app === action.appId);
          if (win && focusWindow) {
            focusWindow(win.id);
            results.push({ action, success: true });
          } else if (openApp) {
            // App not open — open it
            openApp(action.appId);
            results.push({ action, success: true });
          } else {
            results.push({ action, success: false, error: "Window manager unavailable" });
          }
          break;
        }

        // Only exact scoped receipts constitute success. No background retry
        // or fallback to a generic full-record mutation.
        case "add_task": {
          const description=action.description??"";
          if(!validTitle(action.title,300)||typeof description!=="string"||description.length>4000){
            fail(action,"Invalid task details.");break;
          }
          let id;try{id=operationId();}catch{fail(action,"Secure operation identity unavailable. No request sent.");break;}
          const data={title:action.title,description,status:"todo",priority:"medium",operation_id:id};
          const record=await taskBoardApi.create(data,scope,ctrl.signal);
          if(!current()||!taskReceipt(record,data)){fail(action,"Task save not confirmed. Check Tasks before retrying.");break;}
          results.push({action,success:true,recordId:record.id});changed("tasks");break;
        }
        case "complete_task": {
          if(!validTitle(action.title)){fail(action,"Specify one exact task title.");break;}
          const board=normalizeTaskBoard(await taskBoardApi.list(scope,ctrl.signal));
          if(!current()||!board||board.hasMore||board.invalid>0){fail(action,"Complete task list unavailable. Select it in Tasks.");break;}
          const matches=board.items.filter(t=>t.title.trim().toLowerCase()===action.title.trim().toLowerCase());
          if(matches.length!==1){fail(action,matches.length?"Multiple tasks match. Select the exact task in Tasks.":"No exact task found.");break;}
          const task=matches[0],resolved={...action,title:task.title};
          if(task.status==="done"){results.push({action:resolved,success:true,already:true,recordId:task.id});break;}
          if(!task.status_editable||!["todo","doing"].includes(task.status)){fail(action,"Task status needs review in Tasks.");break;}
          const receipt=await taskBoardApi.move(task.id,{status:"done",expected_status:task.status},scope,ctrl.signal);
          if(!current()||!moveReceipt(receipt,task.id,"done")){fail(action,"Status change not confirmed. Refresh Tasks.");break;}
          results.push({action:resolved,success:true,recordId:task.id});changed("tasks");break;
        }
        case "delete_task":
        case "delete_event": {
          // Voice/chat do not expose a reliable record-specific confirmation.
          // Open the appropriate board and leave deletion to its confirmation UI.
          const target=action.type==="delete_task"?"tasks":"calendar";
          if(openApp)openApp(target);
          fail(action,`Select the exact record and confirm deletion in ${target==="tasks"?"Tasks":"Calendar"}. No record was deleted.`);
          break;
        }
        case "invalid_event":
          fail(action,action.reason||"Invalid calendar details.");break;
        case "add_event": {
          if(!validTitle(action.title)||ordinal(action.date)===null||!validTime(action.time)){
            fail(action,"Invalid calendar date, time or title.");break;
          }
          let id;try{id=operationId();}catch{fail(action,"Secure operation identity unavailable. No request sent.");break;}
          const data={title:action.title,date:action.date,time:action.time,color:"#00F0FF",description:"",operation_id:id};
          const record=await calendarBoardApi.create(data,scope,ctrl.signal);
          if(!current()||!calendarReceipt(record,data)){fail(action,"Event save not confirmed. Check Calendar before retrying.");break;}
          results.push({action,success:true,recordId:record.id});changed("calendar");break;
        }

        default:
          results.push({ action, success: false, error: `Unknown action type: ${action.type}` });
      }
    } catch (err) {
      if(workspaceTypes.has(action.type))fail(action,"Change not confirmed. Check the relevant board before retrying.");
      else results.push({action,success:false,error:err.message});
    }
  }
  } finally {
    if(workspaceRequest===ctrl)workspaceRequest=null;
    window.removeEventListener("omniverse:auth-changed",invalidate);
    window.removeEventListener("storage",invalidate);
  }
  return results;
}
