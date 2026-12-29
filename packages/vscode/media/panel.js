// The page of the side panel. It only draws what the extension sends and sends back what the user clicks.
// Everything is written with textContent: names and code come from the user's files and are never read as HTML.
const vscode = acquireVsCodeApi();
const SVG = "http://www.w3.org/2000/svg";
const PERFECT_SCORE = 100;
const GOOD_SCORE = 90;
const FAIR_SCORE = 70;
const RING_RADIUS = 42;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const FILES_PER_PAGE = 30;
const MAX_TILES = 14;
const MAP_WIDTH = 100;
const MAP_HEIGHT = 75;
// A tile smaller than this (in map units) has no room for a readable name.
const MIN_LABEL_WIDTH = 20;
const MIN_LABEL_HEIGHT = 14;
const MIN_BAR_PERCENT = 3;

const MOUTHS = { good: "M48 68 Q60 79 72 68", fair: "M50 71 L70 71", poor: "M49 75 Q60 66 71 75" };

const page = document.getElementById("page");
const state = { tab: "file", folder: [], rule: undefined, shownFiles: FILES_PER_PAGE, scope: "all", checked: [], ...vscode.getState() };

function send(type, details = {}) {
  vscode.postMessage({ type, ...details });
}

/** Creates an element: properties starting with "on" are listeners, the others are attributes. */
function createTag(tag, properties = {}, ...children) {
  const created = document.createElement(tag);
  for (const [name, setting] of Object.entries(properties)) {
    if (name.startsWith("on")) {
      created.addEventListener(name.slice(2), setting);
    } else if (setting !== undefined) {
      created.setAttribute(name, setting);
    }
  }
  created.append(...children.filter((child) => child !== undefined && child !== false));
  return created;
}

function shape(tag, attributes) {
  const created = document.createElementNS(SVG, tag);
  Object.entries(attributes).forEach(([name, setting]) => created.setAttribute(name, setting));
  return created;
}

function levelOf(score) {
  if (score >= GOOD_SCORE) {
    return "good";
  }
  return score >= FAIR_SCORE ? "fair" : "poor";
}

function arc(score, className) {
  const offset = RING_LENGTH * (1 - score / PERFECT_SCORE);
  return shape("circle", { cx: 60, cy: 60, r: RING_RADIUS + 10, class: `arc ${className}`, pathLength: RING_LENGTH, "stroke-dasharray": RING_LENGTH, "stroke-dashoffset": offset, transform: "rotate(-90 60 60)" });
}

/** The face of the logo inside a score ring. It smiles or worries with the score; the pale arc is the score after the fixes. */
function mascot(score, promisedScore) {
  const level = levelOf(score ?? PERFECT_SCORE);
  const drawing = shape("svg", { viewBox: "0 0 120 120", class: "mascot", "aria-hidden": "true" });
  drawing.append(shape("circle", { cx: 60, cy: 60, r: RING_RADIUS + 10, class: "track" }));
  if (score !== undefined) {
    if (promisedScore > score) {
      drawing.append(arc(promisedScore, "promise good"));
    }
    drawing.append(arc(score, level));
  }
  drawing.append(
    shape("path", { class: "face", d: "M60 24 C81 24 90 39 88 56 C94 56 94 70 86 71 C81 86 69 96 60 96 C51 96 39 86 34 71 C26 70 26 56 32 56 C30 39 39 24 60 24 Z" }),
    shape("circle", { class: "eye", cx: 48, cy: 55, r: 4.5 }),
    shape("circle", { class: "eye", cx: 72, cy: 55, r: 4.5 }),
    shape("path", { class: "mouth", d: MOUTHS[level] }),
  );
  if (level === "poor") {
    drawing.append(shape("path", { class: "brow", d: "M42 47 L52 43" }), shape("path", { class: "brow", d: "M78 47 L68 43" }));
  }
  return drawing;
}

function hero({ score, promisedScore, subject, detail }, ...actions) {
  const hasScore = score !== undefined;
  return createTag("section", { class: "hero" },
    createTag("div", { class: "hero-top" },
      mascot(score, promisedScore),
      createTag("div", {},
        hasScore && createTag("div", { class: "score", role: "img", "aria-label": say("Score {score} out of 100", { score }) }, String(score), createTag("small", {}, " /100")),
        createTag("p", { class: hasScore ? "subject" : "subject alone" }, subject),
        createTag("p", { class: "detail" }, detail),
      ),
    ),
    ...actions,
  );
}

function mainButton(label, gain, onclick) {
  return createTag("button", { class: "main", onclick }, createTag("span", {}, label), gain && createTag("span", { class: "gain" }, gain));
}

function secondButton(label, onclick, title) {
  return createTag("button", { class: "second", onclick, title }, label);
}

/** Hands what is left to Claude Code when it is installed, or copies it for another AI. */
function aiButtons(label, scope) {
  const copy = () => send("copyForAI", { scope });
  if (!state.hasClaude) {
    return [secondButton(say("Copy {what} for my AI", { what: label }), copy, say("Copies clear instructions to paste in any AI agent"))];
  }
  return [
    secondButton(say("Let Claude fix {what}", { what: label }), () => send("giveToClaude", { scope }), say("Starts Claude Code with clear instructions for what rules cannot fix")),
    createTag("button", { class: "third", onclick: copy }, say("Copy for another AI")),
  ];
}

/** After a batch of corrections: what changed is compared and given to an AI that did not write it. */
function reviewCard() {
  const copy = createTag("button", { class: "pill", onclick: () => send("copyReview") }, say("Copy for an AI"));
  const claude = state.hasClaude && createTag("button", { class: "pill", onclick: () => send("reviewWithClaude"), title: say("Starts a new session of Claude Code, which only reads and says what to correct") }, say("Ask Claude"));
  return createTag("section", { class: "agents" },
    createTag("div", {}, createTag("b", {}, say("Does it still do the same thing?")),
      createTag("span", { class: "quiet" }, say("Compares the code before and after: texts, numbers, calls and conditions that changed. Then a fresh AI reads the result.")),
      createTag("div", { class: "choices" }, claude, copy)));
}

/** While Claude works: how many issues it was given and how many are left, and a way to its terminal. */
function claudeCard() {
  const claude = state.claude;
  if (!claude) {
    return undefined;
  }
  const isShown = claude.scope === "project" ? state.tab === "project" : state.file?.name === claude.subject;
  const left = claude.scope === "project" ? state.project?.issueTotal : state.file?.issueTotal;
  const progress = isShown && left !== undefined ? say("{count} issues at the start, {left} now", { count: claude.issuesAtStart, left }) : counted(claude.issuesAtStart, "issue");
  return createTag("section", { class: "claude", role: "status" },
    createTag("span", { class: "pulse", "aria-hidden": "true" }),
    createTag("div", {}, createTag("b", {}, say("Claude has {what}", { what: claude.subject })), createTag("span", { class: "quiet" }, progress)),
    createTag("button", { class: "pill", onclick: () => send("showClaude") }, say("Watch")),
  );
}

/** Says whether the AI agents of the project can read this diagnosis by themselves, and lets the user decide. */
function agentsCard() {
  const connected = state.agentsConnected === true;
  const checkers = state.checkedBy ?? [];
  const title = connected ? say("Your AIs read this diagnosis") : say("Your AIs cannot see this yet");
  const checks = checkers.length > 0 ? ` ${say("Each change is also checked by: {names}.", { names: checkers.join(", ") })}` : "";
  const detail = connected
    ? `${say("Just tell any of them: “Look at what HumanReadable says and give me your diagnosis.” Then choose what to correct.")}${checks}`
    : say("Connect them once. Then a simple message is enough: “Look at what HumanReadable says and give me your diagnosis.”");
  const toggle = () => send("connectAgents", { connected: !connected });
  return createTag("section", { class: connected ? "agents connected" : "agents" },
    createTag("div", {}, createTag("b", {}, title), createTag("span", { class: "quiet" }, detail)),
    createTag("button", { class: "pill", onclick: toggle, title: connected ? say("Removes everything HumanReadable added for your AIs") : say("You see what will be added before anything happens") }, connected ? say("Disconnect") : say("Connect")),
  );
}

const TIPS = {
  copies: (tip) => ({
    text: say("{folder} looks like copies: {percent}% of its files also exist elsewhere.", { folder: tip.folder, percent: tip.copiedPercent }),
    action: say("Leave out"),
    act: () => send("leaveOut", { folder: tip.folder }),
  }),
  languages: (tip) => ({
    text: say("{count} names in a second language. Is it on purpose?", { count: tip.count }),
    action: say("Accept both"),
    act: () => send("acceptLanguages"),
  }),
};

/** What would make these results more useful, one click each. */
function tipCards(tips) {
  return tips.map((tip) => {
    const { text, action, act } = TIPS[tip.kind](tip);
    return createTag("section", { class: "agents" }, createTag("div", {}, text), createTag("button", { class: "pill", onclick: act }, action));
  });
}

function doneBanner() {
  const done = state.done;
  return done && createTag("div", { class: "done", role: "status" },
    createTag("span", {}, done.text),
    done.canUndo && createTag("button", { onclick: () => send("undo") }, say("Undo")),
  );
}

/* ---------- File ---------- */

function snippet(issue) {
  const changed = issue.before !== undefined;
  const lines = changed
    ? [...issue.before.map((line) => ["out", line]), ...issue.after.map((line) => ["in", line])]
    : [["", issue.code]];
  return createTag("pre", { class: "snippet" }, ...lines.map(([className, line]) => createTag("span", { class: className }, line || " ")));
}

function issueCard(issue, version) {
  const fix = issue.fixTitle && createTag("button", { class: "pill", onclick: () => send("fixIssue", { position: issue.position, version }) }, say("Fix"));
  return createTag("article", { class: "card" },
    createTag("button", { class: "where", title: issue.message, onclick: () => send("openIssue", { line: issue.line }) },
      createTag("span", { class: "place" }, say("Line {line}", { line: issue.line })),
      createTag("span", { class: "message" }, issue.summary),
    ),
    snippet(issue),
    createTag("div", { class: "foot" }, createTag("span", {}, issue.fixTitle ?? issue.advice), fix),
  );
}

function issueGroups(file) {
  const titles = [...new Set(file.issues.map((issue) => issue.title))];
  return titles.flatMap((title) => {
    const issues = file.issues.filter((issue) => issue.title === title);
    return [
      createTag("h2", { class: "rule" }, title, createTag("span", { class: "count" }, String(issues.length))),
      ...issues.map((issue) => issueCard(issue, file.version)),
    ];
  });
}

function fileTab() {
  const file = state.file;
  if (!file) {
    return [hero({ subject: say("No code file open"), detail: say("Open a file to see how easy it is to read.") })];
  }
  const left = file.leftAfterFix;
  const actions = [
    file.safeFixCount > 0 && mainButton(say("Apply {what}", { what: counted(file.safeFixCount, "fix") }), file.scoreAfterFix > file.score && `${file.score} → ${file.scoreAfterFix}`, () => send("fixFile")),
    ...(left > 0 ? aiButtons(counted(left, "issue"), "file") : []),
    file.safeFixCount === 0 && left > 0 && createTag("p", { class: "settled" }, say("What is left needs a choice that rules cannot make, like a good name. Do it yourself, or let your AI do it.")),
  ];
  const detail = file.issueTotal === 0 ? say("Easy to read. Nothing to fix.") : say("Found: {what}", { what: counted(file.issueTotal, "issue") });
  const hiddenCount = file.issueTotal - file.issues.length;
  return [
    hero({ score: file.score, promisedScore: file.scoreAfterFix, subject: file.name, detail }, ...actions),
    doneBanner(),
    ...issueGroups(file),
    hiddenCount > 0 && createTag("p", { class: "quiet" }, say("And {count} more in this file.", { count: hiddenCount })),
  ];
}

/* ---------- Project ---------- */

function scopeChips() {
  const chip = (label, scope) =>
    createTag("button", { class: "chip", "aria-pressed": String(state.scope === scope), onclick: () => send("scope", { scope }) }, label);
  return createTag("div", { class: "scope" }, chip(say("All files"), "all"), chip(say("Changed files"), "changed"), chip(say("New issues"), "new"));
}

function isInFolder(file) {
  return state.folder.every((part, depth) => file.parts[depth] === part);
}

/** What the map shows at the current level: one tile per subfolder, and one per file directly inside. */
function mapTiles(files) {
  const inside = files.filter(isInFolder);
  const start = state.folder.length;
  let depth = start;
  // A folder that holds everything would be a single tile: its own folders say more.
  while (inside.length > 0 && inside.every((file) => file.parts.length > depth + 1 && file.parts[depth] === inside[0].parts[depth])) {
    depth += 1;
  }
  const tiles = new Map();
  for (const file of inside) {
    const name = file.parts.slice(start, depth + 1).join("/");
    const tile = tiles.get(name) ?? { name, lines: 0, weighted: 0, isFolder: file.parts.length > depth + 1, path: file.path };
    tile.lines += file.lines;
    tile.weighted += file.score * file.lines;
    tiles.set(name, tile);
  }
  const ordered = [...tiles.values()].sort((first, second) => second.lines - first.lines);
  return ordered.map((tile) => ({ ...tile, score: Math.round(tile.weighted / Math.max(tile.lines, 1)) }));
}

/** Cuts the area in two halves of similar weight, again and again, always across its longer side. */
function placeTiles(tiles, area) {
  if (tiles.length <= 1) {
    return tiles.map((tile) => ({ ...tile, area }));
  }
  const total = tiles.reduce((sum, tile) => sum + tile.lines, 0);
  let cut = 1;
  let weight = tiles[0].lines;
  while (cut < tiles.length - 1 && weight + tiles[cut].lines <= total / 2) {
    weight += tiles[cut].lines;
    cut += 1;
  }
  const share = total === 0 ? 1 / 2 : weight / total;
  const isWide = area.width >= area.height;
  const first = isWide ? { ...area, width: area.width * share } : { ...area, height: area.height * share };
  const second = isWide
    ? { ...area, left: area.left + first.width, width: area.width - first.width }
    : { ...area, top: area.top + first.height, height: area.height - first.height };
  return [...placeTiles(tiles.slice(0, cut), first), ...placeTiles(tiles.slice(cut), second)];
}

function openFolder(folder) {
  update({ folder, shownFiles: FILES_PER_PAGE });
}

function mapTile({ name, score, lines, isFolder, path, area }) {
  const percent = (length, whole) => `${(length / whole) * PERFECT_SCORE}%`;
  const position = `left:${percent(area.left, MAP_WIDTH)};top:${percent(area.top, MAP_HEIGHT)};width:${percent(area.width, MAP_WIDTH)};height:${percent(area.height, MAP_HEIGHT)}`;
  const hasRoom = area.width >= MIN_LABEL_WIDTH && area.height >= MIN_LABEL_HEIGHT;
  const label = `${name}: ${score}/100, ${counted(lines, "line")}`;
  const open = () => (isFolder ? openFolder([...state.folder, ...name.split("/")]) : send("openFile", { path }));
  const tile = createTag("button", { class: `tile ${levelOf(score)}${hasRoom ? " named" : ""}`, title: label, "aria-label": label, onclick: open });
  tile.style.cssText = position;
  if (hasRoom) {
    tile.append(createTag("b", {}, name), String(score));
  }
  return tile;
}

function trail() {
  const steps = state.folder.flatMap((part, depth) => [" / ", createTag("button", { onclick: () => openFolder(state.folder.slice(0, depth + 1)) }, part)]);
  const folder = state.folder.join("/");
  const leaveOut = () => {
    openFolder([]);
    send("leaveOut", { folder });
  };
  return createTag("div", { class: "trail" },
    createTag("button", { onclick: () => openFolder([]) }, say("Project")),
    ...steps,
    folder !== "" && createTag("button", { class: "leave", onclick: leaveOut, title: say("For copies, archives and installed code: HumanReadable will not read this folder any more") }, say("Leave this folder out")),
    folder !== "" && createTag("button", { class: "leave", onclick: () => send("protect", { folder }), title: say("HumanReadable still checks it, but no fix changes it, and your AIs are told not to touch it") }, say("Protect")),
  );
}

function projectMap(files) {
  const tiles = mapTiles(files);
  const placed = placeTiles(tiles.slice(0, MAX_TILES), { left: 0, top: 0, width: MAP_WIDTH, height: MAP_HEIGHT });
  const hiddenCount = tiles.length - placed.length;
  return [
    createTag("h2", {}, say("Where the problems are")),
    trail(),
    createTag("div", { class: "map" }, ...placed.map(mapTile)),
    createTag("p", { class: "quiet" }, [say("Bigger means more code, red means hard to read."), hiddenCount > 0 && say("{count} smaller ones not drawn.", { count: hiddenCount })].filter(Boolean).join(" ")),
  ];
}

function ruleMeters(files, titles) {
  const counts = new Map();
  files.forEach((file) => Object.entries(file.rules).forEach(([rule, count]) => counts.set(rule, (counts.get(rule) ?? 0) + count)));
  const ordered = [...counts].sort((first, second) => second[1] - first[1]);
  const highest = ordered[0]?.[1] ?? 1;
  const meters = ordered.map(([rule, count]) => {
    const fill = createTag("i");
    fill.style.width = `${Math.max(MIN_BAR_PERCENT, (count / highest) * PERFECT_SCORE)}%`;
    const toggle = () => update({ rule: state.rule === rule ? undefined : rule, shownFiles: FILES_PER_PAGE });
    return createTag("button", { class: "meter", "aria-pressed": String(state.rule === rule), onclick: toggle },
      createTag("span", {}, titles[rule] ?? rule), createTag("span", { class: "number" }, count.toLocaleString(state.language)), createTag("span", { class: "bar" }, fill));
  });
  return meters.length > 0 ? [createTag("h2", {}, say("Issues by kind")), ...meters] : [];
}

function fileRow(file) {
  const issueCount = state.rule ? file.rules[state.rule] : file.issues;
  return createTag("button", { class: "file", title: file.path, onclick: () => send("openFile", { path: file.path }) },
    createTag("span", { class: `badge ${levelOf(file.score)}` }, String(file.score)),
    createTag("span", { class: "names" }, createTag("b", {}, file.parts[file.parts.length - 1]), createTag("span", { class: "quiet" }, [file.parts.slice(0, -1).join("/") || say("project root"), file.changes > 0 && say("changed: {what}", { what: counted(file.changes, "time") })].filter(Boolean).join(" · "))),
    createTag("span", { class: "quiet" }, String(issueCount)),
  );
}

function fileList(files, titles) {
  const listed = files.filter((file) => file.issues > 0 && (!state.rule || file.rules[state.rule])).sort((first, second) => second.priority - first.priority);
  if (listed.length === 0) {
    return [];
  }
  const title = state.rule ? say("Files with: {what}", { what: inSentence(titles[state.rule] ?? state.rule) }) : say("Files: hard to read and often changed first");
  const more = listed.length > state.shownFiles && createTag("button", { class: "more", onclick: () => update({ shownFiles: state.shownFiles + FILES_PER_PAGE }) }, say("Show more ({count} left)", { count: listed.length - state.shownFiles }));
  return [createTag("h2", {}, title), ...listed.slice(0, state.shownFiles).map(fileRow), more];
}

function waiting(subject, status) {
  const share = status?.total ? status.done / status.total : 0;
  const fill = createTag("i");
  fill.style.width = `${share * PERFECT_SCORE}%`;
  const detail = status?.failure ?? (status?.total ? say("{done} of {total} files read", { done: status.done, total: status.total }) : say("Reading the files…"));
  return hero({ subject, detail }, !status?.failure && createTag("div", { class: "progress" }, fill));
}

function projectActions(project) {
  const isEmpty = project.issueTotal === 0;
  const label = state.scope === "changed" ? say("Fix the changed files") : say("Fix the project");
  return [
    state.scope !== "new" && project.quickFixes > 0 && mainButton(label, counted(project.quickFixes, "quick fix"), () => send("fixProject")),
    ...(isEmpty ? [] : aiButtons(project.steps.length === 1 ? say("the first one") : say("the first {count}", { count: project.steps.length }), "project")),
  ];
}

/** Shows that the numbers follow the changes. */
function updateTime() {
  const time = new Date(state.updatedAt ?? Date.now()).toLocaleTimeString(state.language, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return createTag("p", { class: "quiet updated" }, say("Up to date at {time}", { time }));
}

function projectTab() {
  const project = state.project;
  if (!project) {
    return [scopeChips(), waiting(say("Reading your project"), state.projectStatus)];
  }
  if (state.scope === "new" && !state.pictureDay) {
    return [scopeChips(), pictureCard(), doneBanner()];
  }
  const inFolder = project.files.filter(isInFolder);
  const skipped = project.skippedCount > 0 ? `, ${say("{count} generated or very large left out", { count: project.skippedCount })}` : "";
  const detail = `${counted(project.files.length, "file")}, ${counted(project.issueTotal, state.scope === "new" ? "new issue" : "issue")}${skipped}`;
  const scopeTitles = { changed: say("Changed since the last commit"), new: say("Added since the picture") };
  const subject = scopeTitles[state.scope] ?? project.name;
  if (project.files.length === 0) {
    return [scopeChips(), createTag("p", { class: "empty" }, state.scope === "changed" ? say("No code file changed since the last commit.") : say("No code file that HumanReadable can read in this folder."))];
  }
  return [
    scopeChips(),
    hero({ score: project.score, subject, detail }, state.scope === "all" && scoreCurve(state.history), ...projectActions(project)),
    updateTime(),
    doneBanner(),
    state.scope === "changed" && reviewCard(),
    state.scope === "new" && pictureNote(),
    ...goalSection(project.steps),
    ...causeSection(project.causes),
    agentsCard(),
    ...tipCards(project.tips),
    ...projectMap(project.files),
    ...ruleMeters(inFolder, project.titles),
    ...fileList(inFolder, project.titles),
  ];
}

/* ---------- Cleanup ---------- */

/** Nothing is checked at first: removing is always a choice. */
function toggleChecked(key) {
  const isChecked = state.checked.includes(key);
  update({ checked: isChecked ? state.checked.filter((other) => other !== key) : [...state.checked, key] });
}

function cleanupRow(entry) {
  const isChecked = state.checked.includes(entry.key);
  const box = entry.canBeRemoved && createTag("input", { type: "checkbox", "aria-label": say("Remove {what}", { what: entry.name }), checked: isChecked ? "" : undefined, onchange: () => toggleChecked(entry.key) });
  return createTag("article", { class: box ? "card choice" : "card" },
    box,
    createTag("button", { class: "where", onclick: () => send("openFile", { path: entry.path, line: entry.line }) },
      createTag("span", { class: "message" }, createTag("b", {}, entry.name), createTag("span", { class: "quiet" }, ` ${say(entry.kind)}`)),
    ),
    createTag("div", { class: "foot" }, `${entry.path}. ${entry.reason}`),
  );
}

function cleanupTab() {
  const cleanup = state.cleanup;
  if (!cleanup) {
    return [waiting(say("Looking for unused code"), state.cleanupStatus)];
  }
  const detail = cleanup.total === 0 ? say("Every file and function is used.") : counted(cleanup.total, "possible cleanup");
  const subject = cleanup.safeCount > 0 ? say("{count} safe to remove", { count: cleanup.safeCount }) : say("Nothing to remove for sure");
  const areSafeChecked = cleanup.safeKeys.every((key) => state.checked.includes(key));
  const groups = cleanup.groups.flatMap((group) => [
    createTag("h2", { class: "rule" }, group.label, createTag("span", { class: "count" }, group.total.toLocaleString(state.language))),
    createTag("p", { class: "quiet" }, group.explanation),
    ...group.entries.map(cleanupRow),
    group.total > group.entries.length && createTag("p", { class: "quiet" }, say("And {count} more.", { count: group.total - group.entries.length })),
  ]);
  return [
    hero({ subject, detail },
      state.checked.length > 0 && mainButton(say("Remove what is checked: {count}", { count: state.checked.length }), say("{count} commit", { count: 1 }), () => send("clean", { keys: state.checked })),
      cleanup.safeKeys.length > 0 && secondButton(areSafeChecked ? say("Uncheck all") : say("Check the safe ones"), () => update({ checked: areSafeChecked ? [] : [...new Set([...state.checked, ...cleanup.safeKeys])] })),
      secondButton(say("Look again"), () => send("scanCleanup")),
    ),
    doneBanner(),
    ...groups,
  ];
}

/* ---------- Page ---------- */

const TABS = { file: ["File", fileTab], project: ["Project", projectTab], guide: ["Guide", guideTab], cleanup: ["Cleanup", cleanupTab] };

function showTab(tab) {
  update({ tab });
  send("tab", { tab });
}

function tabBar() {
  return createTag("div", { class: "tabs", role: "tablist" }, ...Object.entries(TABS).map(([tab, [label]]) =>
    createTag("button", { class: "tab", role: "tab", "aria-selected": String(state.tab === tab), onclick: () => showTab(tab) }, say(label))));
}

function draw() {
  const [, content] = TABS[state.tab];
  page.replaceChildren(...[tabBar(), claudeCard(), ...content(), languagePicker()].filter(Boolean));
}

function update(change) {
  Object.assign(state, change);
  vscode.setState({ tab: state.tab, folder: state.folder, rule: state.rule });
  draw();
}

window.addEventListener("message", ({ data: change }) => {
  if (change.project) {
    change.project.files.forEach((file) => (file.parts = file.path.split("/")));
  }
  if (change.cleanup) {
    // What is gone from the list cannot stay checked.
    const removable = new Set([...change.cleanup.safeKeys, ...change.cleanup.groups.flatMap((group) => group.entries.map((entry) => entry.key))]);
    change.checked = state.checked.filter((key) => removable.has(key));
  }
  update(change);
});

draw();
send("ready", { tab: state.tab });
