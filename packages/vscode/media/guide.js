// The "Guide" tab: how to read the project. The tools to draw (createTag, hero…) are in panel.js.

const SHOWN_LANGUAGES = 3;

/** A file of the guide: what it says about itself, or the names it defines. */
function guideRow({ path, summary, names }, detail) {
  const about = summary ?? (names?.length > 0 ? `Defines ${names.join(", ")}` : "");
  return createTag("button", { class: "file guide", title: `Open ${path}`, onclick: () => send("openFile", { path }) },
    createTag("span", { class: "names" }, createTag("b", {}, path), about !== "" && createTag("span", { class: "quiet about" }, about)),
    detail && createTag("span", { class: "quiet" }, detail),
  );
}

function readingStep({ path, why }, position) {
  return createTag("button", { class: "file step", onclick: () => send("openFile", { path }) },
    createTag("span", { class: "number" }, String(position + 1)),
    createTag("span", { class: "names" }, createTag("b", {}, path), createTag("span", { class: "quiet" }, why)),
  );
}

function folderCard({ path, fileCount, languages, summary, uses, isTests }) {
  const details = [isTests && "tests", counted(fileCount, "file"), languages.slice(0, SHOWN_LANGUAGES).join(", ")].filter(Boolean).join(" · ");
  return createTag("article", { class: "card folder" },
    createTag("div", { class: "folder-top" }, createTag("b", {}, path === "." ? "Project root" : `${path}/`), createTag("span", { class: "quiet" }, details)),
    summary && createTag("p", {}, summary),
    uses.length > 0 && createTag("p", { class: "quiet" }, `Uses ${uses.join(", ")}`),
  );
}

function guideSection(title, explanation, rows) {
  return rows.length === 0 ? [] : [createTag("h2", {}, title), explanation && createTag("p", { class: "quiet" }, explanation), ...rows];
}

function guideTab() {
  const guide = state.guide;
  if (!guide) {
    return [waiting("Finding the way through your project", state.guideStatus)];
  }
  const detail = `${counted(guide.fileCount, "file")}, ${guide.lineTotal.toLocaleString("en")} lines`;
  const unlinked = guide.unlinkedLanguages.join(", ");
  return [
    hero({ subject: `How to read ${guide.name}`, detail }, secondButton("Read the project again", () => send("readGuide"))),
    ...guideSection("Read in this order", undefined, guide.readingOrder.map(readingStep)),
    ...guideSection("Where programs start", undefined, guide.entryPoints.map((file) => guideRow(file, file.reachCount > 0 && `uses ${file.reachCount}`))),
    ...guideSection("What the rest relies on", "A change here reaches many files.", guide.centralFiles.map((file) => guideRow(file, `used by ${file.userCount}`))),
    ...guideSection("Folders", undefined, guide.folders.map(folderCard)),
    unlinked !== "" && createTag("p", { class: "quiet" }, `The links between files are not read yet in ${unlinked}.`),
  ];
}
