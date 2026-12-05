import type { Application, Round } from "./domain";

// A parsed task-list item supplies the offset of its actual list marker.
export function toggleMarkdownTask(
  markdown: string,
  offset: number,
  checked: boolean,
) {
  const marker = markdown
    .slice(offset)
    .match(/^(?:[-+*]|\d{1,9}[.)])[ \t]+\[[ xX]\](?=\s|$)/);
  if (!marker) return markdown;
  const stateOffset = offset + marker[0].length - 2;
  return (
    markdown.slice(0, stateOffset) +
    (checked ? "x" : " ") +
    markdown.slice(stateOffset + 1)
  );
}

function heading(value: string) {
  return value
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\`*_{}\[\]<>#!|]/g, "\\$&");
}

function section(title: string, note: string) {
  return `${title}\n\n${note}`;
}

function roundSections(round: Round, index: number) {
  return [
    `## Round ${index + 1}: ${heading(round.title)}\n\nDate: ${round.date || "Unscheduled"}${round.time ? ` ${round.time}` : ""} · ${round.status}`,
    section("### Preparation notes", round.prep),
    section("### Interview notes", round.notes),
  ].join("\n\n");
}

export function exportRoundNotes(
  application: Application,
  round: Round,
  index: number,
) {
  return `# ${heading(application.company)} — ${heading(application.role)}\n\n${roundSections(round, index)}\n`;
}

export function exportApplicationNotes(application: Application) {
  return (
    [
      `# ${heading(application.company)} — ${heading(application.role)}`,
      section("## Application notes", application.notes),
      ...application.rounds.map(roundSections),
    ].join("\n\n") + "\n"
  );
}

export function downloadMarkdown(filename: string, markdown: string) {
  const url = URL.createObjectURL(
    new Blob([markdown], { type: "text/markdown;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download =
    (filename
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 90) || "hound-notes") + ".md";
  link.click();
  // The browser consumes the URL asynchronously when starting the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
