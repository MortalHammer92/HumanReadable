// The parts of the "Project" tab that help to choose: the curve, the short goal, and what comes back the most.
const CURVE_WIDTH = 120;
const CURVE_HEIGHT = 28;
const CURVE_MARGIN = 3;
// A change of a few points must not look like a cliff.
const MIN_CURVE_RANGE = 10;

function shownDay(day) {
  return new Date(`${day}T12:00:00`).toLocaleDateString(state.language, { day: "numeric", month: "long" });
}

/** The score day after day, once there are two days to compare. */
function scoreCurve(history) {
  if (!history || history.length < 2) {
    return undefined;
  }
  const scores = history.map((point) => point.score);
  const lowest = Math.min(...scores, Math.max(...scores) - MIN_CURVE_RANGE);
  const range = Math.max(...scores) - lowest;
  const times = history.map((point) => Date.parse(point.day));
  const [first, last] = [times[0], times[times.length - 1]];
  const points = scores.map((score, position) => [
    CURVE_MARGIN + ((times[position] - first) / (last - first)) * (CURVE_WIDTH - 2 * CURVE_MARGIN),
    CURVE_HEIGHT - CURVE_MARGIN - ((score - lowest) / range) * (CURVE_HEIGHT - 2 * CURVE_MARGIN),
  ]);
  const drawing = shape("svg", { viewBox: `0 0 ${CURVE_WIDTH} ${CURVE_HEIGHT}`, class: "curve", "aria-hidden": "true" });
  const [endLeft, endTop] = points[points.length - 1];
  drawing.append(shape("polyline", { points: points.map((point) => point.join(",")).join(" ") }), shape("circle", { cx: endLeft, cy: endTop, r: 2.5 }));
  const day = shownDay(history[0].day);
  const change = scores[scores.length - 1] - scores[0];
  const text = change === 0 ? say("Stable since {day}", { day }) : say("{change} since {day}", { change: `${change > 0 ? "+" : "−"}${Math.abs(change)}`, day });
  return createTag("div", { class: "progress-line" }, drawing, createTag("span", {}, text));
}

/** A goal that fits in one sitting, instead of thousands of issues. */
function goalSection(steps) {
  if (steps.length === 0) {
    return [];
  }
  const rows = steps.map(({ path, line, title, summary }, position) =>
    createTag("button", { class: "file step", title: `${path}:${line}`, onclick: () => send("openFile", { path, line }) },
      createTag("span", { class: "number" }, String(position + 1)),
      createTag("span", { class: "names" }, createTag("b", {}, summary), createTag("span", { class: "quiet" }, `${path}:${line} · ${inSentence(title)}`)),
    ));
  return [createTag("h2", {}, steps.length === 1 ? say("Start with this one") : say("Start with these {count}", { count: steps.length })), createTag("p", { class: "quiet" }, say("The corrections that would help readers the most.")), ...rows];
}

/** One decision settles all the issues about a name or a number. */
function causeSection(causes) {
  if (causes.length === 0) {
    return [];
  }
  const rows = causes.map(({ subject, title, count, fileCount, path, line, accept }) =>
    createTag("div", { class: "cause" },
      createTag("button", { class: "names", title: say("See one in {path}", { path }), onclick: () => send("openFile", { path, line }) },
        createTag("code", {}, subject),
        createTag("span", { class: "quiet" }, `${counted(count, "time")}, ${counted(fileCount, "file")} · ${inSentence(title)}`)),
      accept !== undefined && createTag("button", { class: "pill", title: say("Adds {what} to the accepted ones in .humanreadable.json", { what: String(accept) }), onclick: () => send("accept", { accepted: accept }) }, say("Accept")),
    ));
  return [createTag("h2", {}, say("What comes back the most")), createTag("p", { class: "quiet" }, say("Is it clear for everyone who reads this code? Accept it once. If not, rename it.")), ...rows];
}

/** Before the first picture, "New issues" has nothing to compare with. */
function pictureCard() {
  return hero({ subject: say("Judge only what you add"), detail: say("Take a picture of the project today. From then on, this view only shows the issues that were not there, so an old project can improve step by step.") },
    mainButton(say("Take the picture"), undefined, () => send("takePicture")),
    createTag("p", { class: "settled" }, say("It writes one file, .humanreadable-baseline.json, at the root of the project.")));
}

function pictureNote() {
  return createTag("p", { class: "quiet" }, `${say("Compared with the picture of {day}.", { day: shownDay(state.pictureDay) })} `,
    createTag("button", { class: "link", onclick: () => send("takePicture"), title: say("Today's issues will be the known ones") }, say("Take a new one")));
}
