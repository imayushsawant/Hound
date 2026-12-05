import { createContext, useContext, useId, useState } from "react";
import { Download } from "./hound-icons";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { downloadMarkdown, toggleMarkdownTask } from "../lib/notes";
import "./markdown-note.css";

const TaskOffset = createContext<number | undefined>(undefined);
const TaskUpdate = createContext<(offset: number, checked: boolean) => void>(
  () => {},
);

function PreviewTask({ checked }: { checked: boolean }) {
  const offset = useContext(TaskOffset);
  const update = useContext(TaskUpdate);
  return (
    <input
      type="checkbox"
      aria-label={checked ? "Mark task incomplete" : "Mark task complete"}
      checked={checked}
      disabled={offset === undefined}
      onChange={(event) => {
        if (offset !== undefined) update(offset, event.target.checked);
      }}
    />
  );
}

export function MarkdownNote({
  label,
  value,
  filename,
  onSave,
}: {
  label: string;
  value: string;
  filename: string;
  onSave: (markdown: string) => void;
}) {
  const id = useId();
  const [preview, setPreview] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? value;

  function save(markdown: string) {
    if (markdown !== value) onSave(markdown);
    setDraft(null);
  }

  return (
    <section className="markdown-note" aria-labelledby={id}>
      <div className="markdown-note-toolbar">
        <h2 id={id}>{label}</h2>
        <div role="group" aria-label={`${label} controls`}>
          <button
            type="button"
            className="button small"
            aria-pressed={preview}
            onClick={() => {
              save(text);
              setPreview(!preview);
            }}
          >
            {preview ? "Write" : "Preview"}
          </button>
          <button
            type="button"
            className="button small"
            aria-label={`Download ${label.toLowerCase()}`}
            onClick={() => downloadMarkdown(filename, text)}
          >
            <Download size={14} /> Download
          </button>
        </div>
      </div>
      {preview ? (
        <MarkdownPreview text={text} onChange={save} />
      ) : (
        <textarea
          aria-labelledby={id}
          value={text}
          rows={7}
          maxLength={200000}
          placeholder="Write in Markdown…"
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={(event) => save(event.currentTarget.value)}
        />
      )}
    </section>
  );
}

function MarkdownPreview({
  text,
  onChange,
}: {
  text: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="markdown-note-preview">
      {text.trim() ? (
        <TaskUpdate.Provider
          value={(offset, checked) =>
            onChange(toggleMarkdownTask(text, offset, checked))
          }
        >
          <Markdown
            remarkPlugins={[remarkGfm]}
            skipHtml
            disallowedElements={["img"]}
            components={{
              li: ({ node, children, ...props }) => (
                <li {...props}>
                  <TaskOffset.Provider value={node?.position?.start.offset}>
                    {children}
                  </TaskOffset.Provider>
                </li>
              ),
              input: ({ checked }) => (
                <PreviewTask checked={Boolean(checked)} />
              ),
              a: ({ node: _, href, ...props }) => (
                <a
                  {...props}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(event) => {
                    if (href && /^https?:\/\//i.test(href) && window.houndDesktop?.openExternal) {
                      event.preventDefault();
                      void window.houndDesktop.openExternal(href);
                    }
                  }}
                />
              ),
            }}
          >
            {text}
          </Markdown>
        </TaskUpdate.Provider>
      ) : (
        <p className="muted">This note is empty.</p>
      )}
    </div>
  );
}
