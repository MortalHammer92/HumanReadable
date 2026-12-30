// The texts of the page in the language of the user. Each one is found by its English version.

/** `say("{count} files", { count: 3 })`: a text that has no translation stays in English. */
function say(source, values = {}) {
  const text = state.texts?.[source] ?? source;
  return text.replace(/\{(\w+)\}/g, (written, name) => {
    const inserted = values[name] ?? written;
    return typeof inserted === "number" ? inserted.toLocaleString(state.language) : inserted;
  });
}

/** French says "0 fichier", the other languages "0 files". */
function isSingular(count) {
  return count === 1 || (count === 0 && state.language === "fr");
}

/** `counted(3, "file")`: 3 files. The translations have both forms, "{count} file" and "{count} files". */
function counted(count, word) {
  return say(isSingular(count) ? `{count} ${word}` : `{count} ${word}${word.endsWith("x") ? "es" : "s"}`, { count });
}

/** For the middle of a sentence. German and names like HTML keep their capital letters. */
function inSentence(text) {
  return state.language === "de" || /^\p{Lu}{2}/u.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1);
}

/** At the end of each tab: the language can be changed without looking for the settings. */
function languagePicker() {
  const options = Object.entries(state.languageNames ?? {}).map(([language, name]) => {
    return createTag("option", { value: language, selected: language === state.language ? "" : undefined }, name);
  });
  const choose = ({ target }) => send("language", { language: target.value });
  return options.length > 0 && createTag("footer", { class: "language" }, createTag("span", { class: "quiet" }, `HumanReadable ${state.version ?? ""}`), createTag("select", { "aria-label": say("Language"), onchange: choose }, ...options));
}
