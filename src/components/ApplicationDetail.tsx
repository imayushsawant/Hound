import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  ChevronLeft,
  Clock3,
  Download,
  ExternalLink,
  Maximize2,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from "./hound-icons";
import { LocationSelect, SourceSelect } from "./application-fields";
import { MarkdownNote } from "./markdown-note";
import { Empty, Logo, StageSelect, downloadBlob, openSafeExternal } from "./WorkspaceShared";
import { clsx } from "../lib/clsx";
import { companyWebsite } from "../lib/company-logo";
import {
  day,
  formatDate,
  nextAction,
  safeUrl,
  terminal,
  type Application,
  type Round,
} from "../lib/domain";
import { readFile, saveFile } from "../lib/files";
import { downloadMarkdown, exportRoundNotes } from "../lib/notes";
import { resumeContentType, resumeSizeLimit } from "../lib/resume-types";

export function ApplicationDetail({
  application: a,
  country,
  followUpDays,
  initialRoundNote,
  onDismissFirstActionHint,
  website,
  onEditCompany,
  completionRoundId,
  onFinishCompletion,
  onClose,
  onUpdate,
  onCreateRound,
  onUpdateRound,
  onReorderRounds,
  onDeleteRound,
  onDelete,
  notify,
}: {
  application: Application;
  country: string;
  followUpDays: number;
  initialRoundNote?: { roundId: string; field: "prep" | "notes" } | null;
  onDismissFirstActionHint?: () => void;
  website: string;
  onEditCompany: () => void;
  completionRoundId?: string;
  onFinishCompletion: () => void;
  onClose: () => void;
  onUpdate: (p: Partial<Application>) => void;
  onCreateRound: (input: { title: string; date: string; time?: string }) => Promise<void>;
  onUpdateRound: (roundId: string, patch: Partial<Round>) => Promise<void>;
  onReorderRounds: (orderedIds: string[]) => Promise<void>;
  onDeleteRound: (roundId: string) => Promise<void>;
  onDelete: () => void;
  notify: (s: string) => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  const nextActionInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    back.current?.focus();
  }, []);

  const normalizedWebsite = companyWebsite(website);
  const computedAction = nextAction({ ...a, nextAction: "" }, followUpDays);

  function moveRound(from: number, to: number) {
    const rounds = [...a.rounds];
    [rounds[from], rounds[to]] = [rounds[to], rounds[from]];
    void onReorderRounds(rounds.map((r) => r.id));
  }

  const [overviewDraft, setOverviewDraft] = useState<{
    location: string;
    source: string;
  } | null>(null);
  const applicationNotesId = useId();
  const completedRoundNextAction = useRef<HTMLInputElement>(null);
  const [resumeExpanded, setResumeExpanded] = useState(false);
  const resumeSection = useRef<HTMLElement>(null);
  const previewWasExpanded = useRef(false);

  useEffect(() => {
    if (resumeExpanded || previewWasExpanded.current)
      resumeSection.current?.scrollIntoView({ block: "start" });
    previewWasExpanded.current = resumeExpanded;
  }, [resumeExpanded]);

  useEffect(() => {
    if (!completionRoundId) return;
    const field = completedRoundNextAction.current;
    field?.closest(".round-card")?.scrollIntoView({ block: "start" });
    field?.focus();
  }, [completionRoundId]);

  const resumeInput = useRef<HTMLInputElement>(null);
  const [selectedResume, setSelectedResume] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resumePreview, setResumePreview] = useState<
    | { id: string; url: string; error?: never }
    | { id: string; url?: never; error: string }
    | null
  >(null);

  const resumeId = a.resumeId;
  const isPdf = /\.pdf$/i.test(a.resumeName);
  const currentPreview = resumePreview?.id === resumeId ? resumePreview : null;
  const hasDesktopResume = Boolean(window.houndDesktop?.saveResumeFile && window.houndDesktop?.readResumeFile);

  useEffect(() => {
    if (!resumeExpanded || !resumeId || !isPdf) return;
    const controller = new AbortController();
    const { signal } = controller;
    let objectUrl = "";

    async function loadPreview(id: string) {
      try {
        let pdfBlob: Blob | undefined;
        if (hasDesktopResume && window.houndDesktop?.readResumeFile) {
          const result = await window.houndDesktop.readResumeFile(id);
          if (signal.aborted) return;
          if (!result.success || !result.data) {
            throw new Error(result.error || "The stored PDF is missing. Upload the resume again.");
          }
          const copy = new Uint8Array(result.data.byteLength);
          copy.set(result.data);
          pdfBlob = new Blob([copy], { type: "application/pdf" });
        } else {
          const file = await readFile(id);
          if (signal.aborted) return;
          if (!file) {
            throw new Error("The stored PDF is missing. Upload the resume again.");
          }
          pdfBlob = file.slice(0, file.size, "application/pdf");
        }
        objectUrl = URL.createObjectURL(pdfBlob);
        setResumePreview({ id, url: objectUrl });
      } catch (error) {
        if (!signal.aborted) {
          setResumePreview({
            id,
            error:
              error instanceof Error
                ? error.message
                : "The PDF could not be loaded.",
          });
        }
      }
    }

    void loadPreview(resumeId);
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [hasDesktopResume, isPdf, resumeExpanded, resumeId]);

  const [addRound, setAddRound] = useState(false);
  const [roundNote, setRoundNote] = useState<{
    roundId: string;
    field: "prep" | "notes";
  } | null>(initialRoundNote ?? null);

  useEffect(() => {
    if (initialRoundNote) setRoundNote(initialRoundNote);
  }, [initialRoundNote]);

  const noteHeading = useRef<HTMLHeadingElement>(null);
  const noteOrigin = useRef<{
    button: HTMLButtonElement;
    scroll: number;
  } | null>(null);
  const noteRoundIndex = a.rounds.findIndex(
    (round) => round.id === roundNote?.roundId,
  );
  const noteRound = a.rounds[noteRoundIndex];
  const editingRoundNote = Boolean(roundNote && noteRound);

  useEffect(() => {
    if (editingRoundNote) {
      noteHeading.current?.focus();
      window.scrollTo(0, 0);
    } else if (noteOrigin.current) {
      const { button, scroll } = noteOrigin.current;
      button.focus({ preventScroll: true });
      window.scrollTo(0, scroll);
      noteOrigin.current = null;
    }
  }, [editingRoundNote]);

  function selectResume(file: File) {
    setUploadError("");
    if (
      !resumeContentType(file.name) ||
      file.size === 0 ||
      file.size > resumeSizeLimit
    ) {
      setSelectedResume(null);
      setUploadError("Choose a non-empty PDF, DOC, or DOCX file up to 10 MB.");
      return;
    }
    setSelectedResume(file);
  }

  async function onUpload() {
    if (!selectedResume || busy) return;
    setBusy(true);
    setUploadError("");
    try {
      let uploadedId: string;
      let uploadedName: string;
      if (hasDesktopResume && window.houndDesktop?.saveResumeFile) {
        const buffer = await selectedResume.arrayBuffer();
        const saved = await window.houndDesktop.saveResumeFile({
          companyName: a.company,
          role: a.role,
          date: a.applied || day(),
          fileName: selectedResume.name,
          fileBuffer: new Uint8Array(buffer),
        });
        if (!saved.success) {
          throw new Error(saved.error || "Could not store the resume. Please try again.");
        }
        uploadedId = saved.relativePath;
        uploadedName = saved.fileName;
      } else {
        uploadedId = await saveFile(selectedResume);
        uploadedName = selectedResume.name;
      }
      onUpdate({ resumeId: uploadedId, resumeName: uploadedName });
      setSelectedResume(null);
      setResumeExpanded(/\.pdf$/i.test(uploadedName));
      notify(hasDesktopResume ? "Resume saved" : "Resume saved in this browser");
    } catch (error) {
      setUploadError(
        error instanceof Error
          ? error.message
          : "Could not store the resume. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const noteFilename = `${a.company}-${a.role}`;

  return (
    <>
      <div
        className={clsx(
          "application-detail-body",
          resumeExpanded && "is-resume-expanded",
        )}
        hidden={editingRoundNote}
      >
        <div className="application-detail-nav">
          <button ref={back} className="text-button" onClick={onClose}>
            <ChevronLeft size={16} /> Back to workspace
          </button>
        </div>
        <header className="application-detail-header">
          <Logo name={a.company} />
          <div className="application-identity">
            <h1>{a.company}</h1>
            <p>
              {a.role} <span>· {a.employment}</span>
            </p>
            <div className="application-detail-meta">
              {a.location && <span>{a.location}</span>}
              {a.applied && <span>Applied {a.applied}</span>}
              <span>Updated {a.updated || "—"}</span>
            </div>
          </div>
          <div className="application-header-actions">
            <StageSelect
              stage={a.stage}
              label="Application stage"
              onChange={(stage) => onUpdate({ stage })}
            />
            <button
              type="button"
              className="icon-button"
              onClick={onDelete}
              aria-label="Delete application"
            >
              <Trash2 size={17} />
            </button>
          </div>
        </header>
        <div className="application-overview-group">
          <section className="application-section application-overview">
            <div className="application-section-heading">
              <h2>Application overview</h2>
              {!overviewDraft && (
                <button
                  type="button"
                  className="button small"
                  onClick={() =>
                    setOverviewDraft({ location: a.location, source: a.source })
                  }
                >
                  <Pencil size={14} /> Edit overview
                </button>
              )}
            </div>
            {overviewDraft ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  const role = String(data.get("role")).trim();
                  if (!role) return;
                  onUpdate({
                    role,
                    location: overviewDraft.location,
                    source: overviewDraft.source,
                    employment: String(data.get("employment")),
                    workMode: String(data.get("workMode")),
                    compensation: String(data.get("compensation")).trim(),
                    applied: String(data.get("applied")),
                    url: String(data.get("url")).trim(),
                  });
                  setOverviewDraft(null);
                }}
              >
                <div className="form-grid">
                  <label>
                    Role
                    <input
                      name="role"
                      defaultValue={a.role}
                      required
                      maxLength={160}
                      autoFocus
                    />
                  </label>
                  <label>
                    Location
                    <LocationSelect
                      country={country}
                      value={overviewDraft.location}
                      onChange={(location) =>
                        setOverviewDraft({ ...overviewDraft, location })
                      }
                    />
                  </label>
                  <label>
                    Employment type
                    <select name="employment" defaultValue={a.employment}>
                      {Array.from(
                        new Set([
                          a.employment,
                          "Full-time",
                          "Internship",
                          "Contract",
                          "Part-time",
                        ]),
                      )
                        .filter(Boolean)
                        .map((option) => (
                          <option key={option}>{option}</option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Work mode
                    <select name="workMode" defaultValue={a.workMode ?? ""}>
                      <option value="">Select work mode</option>
                      {Array.from(
                        new Set([a.workMode, "Remote", "Hybrid", "On-site"]),
                      )
                        .filter(Boolean)
                        .map((option) => (
                          <option key={option}>{option}</option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Compensation
                    <input
                      name="compensation"
                      defaultValue={a.compensation ?? ""}
                      placeholder={
                        a.employment === "Internship"
                          ? "e.g. ₹30,000 per month"
                          : "e.g. ₹15 lakh CTC"
                      }
                    />
                  </label>
                  <label>
                    Applied date
                    <input
                      name="applied"
                      type="date"
                      defaultValue={a.applied}
                    />
                  </label>
                  <label>
                    Source
                    <SourceSelect
                      value={overviewDraft.source}
                      onChange={(source) =>
                        setOverviewDraft({ ...overviewDraft, source })
                      }
                    />
                  </label>
                  <label>
                    Posting URL
                    <input
                      name="url"
                      defaultValue={a.url}
                      placeholder="https://…"
                    />
                  </label>
                </div>
                <div className="application-section-actions">
                  <button
                    type="button"
                    className="button"
                    onClick={() => setOverviewDraft(null)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="button primary">
                    Save overview
                  </button>
                </div>
              </form>
            ) : (
              <dl className="application-facts">
                {[
                  ["Work mode", a.workMode],
                  ["Compensation", a.compensation],
                  ["Source", a.source],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value || "—"}</dd>
                  </div>
                ))}
                <div>
                  <dt>Posting URL</dt>
                  <dd>
                    {a.url && safeUrl(a.url) ? (
                      <a
                        href={safeUrl(a.url)}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => {
                          e.preventDefault();
                          openSafeExternal(safeUrl(a.url));
                        }}
                      >
                        Open job posting <ExternalLink size={13} />
                      </a>
                    ) : (
                      a.url || "—"
                    )}
                  </dd>
                </div>
              </dl>
            )}
            <div className="application-next-action">
              <h3>
                <Clock3 size={18} /> Next action
              </h3>
              <input
                aria-label="Next action"
                ref={nextActionInput}
                key={a.nextAction || computedAction}
                defaultValue={a.nextAction || computedAction}
                placeholder="Add a next action"
                onBlur={(e) => {
                  const value = e.currentTarget.value.trim();
                  if (value !== (a.nextAction || computedAction))
                    onUpdate({ nextAction: value });
                  if (!value) e.currentTarget.value = computedAction;
                }}
              />
              {onDismissFirstActionHint && (
                <div className="first-action-hint">
                  <p>
                    Use this field to plan your next step. Follow-ups for active
                    applications appear in Overview when they’re due.
                  </p>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      onDismissFirstActionHint();
                      nextActionInput.current?.focus();
                    }}
                  >
                    Got it
                  </button>
                </div>
              )}
              {nextAction(a, followUpDays) === "Follow up" && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => onUpdate({ followUpDone: true })}
                >
                  <Check size={15} />
                  Mark follow-up done
                </button>
              )}
            </div>
          </section>
          <section className="application-section">
            <div className="application-section-heading">
              <h2>Company details</h2>
              <button
                type="button"
                className="button small"
                onClick={onEditCompany}
              >
                <Pencil size={14} /> Edit company
              </button>
            </div>
            <dl className="application-facts">
              <div>
                <dt>Website</dt>
                <dd>
                  {normalizedWebsite ? (
                    <a
                      href={normalizedWebsite}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => {
                        e.preventDefault();
                        openSafeExternal(normalizedWebsite);
                      }}
                    >
                      {new URL(normalizedWebsite).hostname}{" "}
                      <ExternalLink size={13} />
                    </a>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
            </dl>
          </section>
          <section className="application-section application-notes">
            <h2>
              <label htmlFor={applicationNotesId}>Application notes</label>
            </h2>
            <textarea
              id={applicationNotesId}
              key={`notes-${a.id}-${a.notes}`}
              defaultValue={a.notes}
              rows={5}
              maxLength={200000}
              placeholder="Write a note…"
              onBlur={(event) => {
                if (event.currentTarget.value !== a.notes)
                  onUpdate({ notes: event.currentTarget.value });
              }}
            />
          </section>
          <section
            className="application-section application-resume"
            ref={resumeSection}
          >
            <div className="application-section-heading">
              <div>
                <h2>Resume</h2>
                {a.resumeName && (
                  <p className="resume-filename">{a.resumeName}</p>
                )}
              </div>
              <div className="application-section-actions">
                {resumeId && isPdf && (
                  <button
                    type="button"
                    className="button small"
                    aria-expanded={resumeExpanded}
                    onClick={() => {
                      setResumePreview(null);
                      setResumeExpanded(!resumeExpanded);
                    }}
                  >
                    {resumeExpanded ? <X size={15} /> : <Maximize2 size={15} />}
                    {resumeExpanded ? "Close preview" : "Preview resume"}
                  </button>
                )}
                {resumeExpanded && (hasDesktopResume || currentPreview?.url) && (
                  <button
                    type="button"
                    className="button small"
                    onClick={() => {
                      if (hasDesktopResume && resumeId && window.houndDesktop?.openPath) {
                        void window.houndDesktop.openPath(resumeId);
                      } else if (currentPreview?.url) {
                        window.open(currentPreview.url, "_blank", "noopener,noreferrer");
                      }
                    }}
                  >
                    <ExternalLink size={15} />
                    Open PDF
                  </button>
                )}
                <button
                  type="button"
                  className="button small"
                  disabled={busy}
                  onClick={() => resumeInput.current?.click()}
                >
                  Choose file
                </button>
                <input
                  ref={resumeInput}
                  type="file"
                  accept=".pdf,.doc,.docx"
                  aria-label="Resume file"
                  hidden
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) selectResume(file);
                  }}
                />
                <button
                  type="button"
                  className="button primary small"
                  disabled={busy || !selectedResume}
                  onClick={() => void onUpload()}
                >
                  <Upload size={15} />
                  {busy ? "Uploading…" : "Upload resume"}
                </button>
                {resumeId && (
                  <>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Download resume"
                      title="Download resume"
                      onClick={async () => {
                        try {
                          if (hasDesktopResume && window.houndDesktop?.readResumeFile) {
                            const res = await window.houndDesktop.readResumeFile(resumeId);
                            if (!res.success || !res.data) throw new Error("Resume unavailable");
                            const copy = new Uint8Array(res.data.byteLength);
                            copy.set(res.data);
                            downloadBlob(
                              new Blob([copy], { type: res.mimeType || "application/octet-stream" }),
                              a.resumeName || res.fileName || "resume.pdf",
                            );
                          } else {
                            const file = await readFile(resumeId);
                            if (!file) throw new Error("Resume unavailable");
                            downloadBlob(file, a.resumeName);
                          }
                        } catch {
                          notify("Could not read the resume.");
                        }
                      }}
                    >
                      <Download size={17} />
                    </button>
                    <button
                      type="button"
                      className="icon-button danger"
                      aria-label="Remove resume"
                      title="Remove resume"
                      disabled={busy}
                      onClick={() => {
                        setResumeExpanded(false);
                        setResumePreview(null);
                        onUpdate({ resumeId: null, resumeName: "" });
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </>
                )}
              </div>
            </div>
            {selectedResume && (
              <p className="resume-empty" role="status">
                Selected file: {selectedResume.name}
              </p>
            )}
            {uploadError && (
              <p className="resume-error" role="alert">
                {uploadError}
              </p>
            )}
            {!resumeId && !selectedResume && !uploadError && (
              <p className="resume-empty">
                Upload a PDF, DOC or DOCX up to 10 MB.
              </p>
            )}
            {resumeId && !isPdf && (
              <p className="resume-empty">
                Download this Word document to view it.
              </p>
            )}
            {resumeExpanded &&
              isPdf &&
              (currentPreview?.url ? (
                <iframe
                  className="resume-preview"
                  title="Full-screen resume PDF"
                  src={currentPreview.url + "#view=Fit"}
                />
              ) : currentPreview?.error ? (
                <p className="resume-error" role="alert">
                  {currentPreview.error}
                </p>
              ) : (
                <p className="resume-empty" role="status">
                  Loading resume…
                </p>
              ))}
          </section>
        </div>
        {terminal.includes(a.stage) && (
          <section className="application-section detail-form">
            <h2>Outcome</h2>
            <label>
              Application outcome
              <textarea
                rows={3}
                key={`outcome-${a.id}-${a.outcome ?? ""}`}
                defaultValue={a.outcome ?? ""}
                onBlur={(e) => {
                  if (e.target.value !== (a.outcome ?? ""))
                    onUpdate({ outcome: e.target.value });
                }}
              />
            </label>
            {a.stage === "Offer" && (
              <label>
                Offer details
                <textarea
                  rows={3}
                  key={`offer-${a.id}-${a.offer}`}
                  defaultValue={a.offer}
                  placeholder="Compensation, benefits, joining date…"
                  onBlur={(e) => {
                    if (e.target.value !== a.offer)
                      onUpdate({ offer: e.target.value });
                  }}
                />
              </label>
            )}
            {a.stage === "Rejected" && (
              <label>
                Rejection notes
                <textarea
                  rows={2}
                  key={`rejection-${a.id}-${a.rejection}`}
                  defaultValue={a.rejection}
                  placeholder="Feedback or reason, if shared"
                  onBlur={(e) => {
                    if (e.target.value !== a.rejection)
                      onUpdate({ rejection: e.target.value });
                  }}
                />
              </label>
            )}
            <p className="save-hint">
              <Check size={13} />
              Changes save when you leave a field.
            </p>
          </section>
        )}
        <section className="application-section rounds-panel">
          <div className="section-title">
            <h2>Rounds and timeline</h2>
            <button
              type="button"
              className="button small"
              onClick={() => setAddRound(!addRound)}
            >
              <Plus size={15} />
              Add round
            </button>
          </div>
          {addRound && (
            <form
              className="round-add"
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const title = String(data.get("title") || "").trim();
                const date = String(data.get("date") || day(1)).trim();
                const time = String(data.get("time") || "").trim();
                if (!title || !date) return;
                void onCreateRound({ title, date, time });
                setAddRound(false);
              }}
            >
              <label>
                Round name
                <input
                  name="title"
                  defaultValue={`Round ${a.rounds.length + 1}`}
                  placeholder="e.g. Technical interview"
                  required
                  autoFocus
                />
              </label>
              <label>
                Date
                <input name="date" type="date" defaultValue={day(1)} required />
              </label>
              <label>
                Time
                <input name="time" type="time" />
              </label>
              <button type="submit" className="button primary small">
                Save round
              </button>
            </form>
          )}
          {a.rounds.map((r, i) => (
            <section key={r.id} className="round-card">
              <div className="round-title">
                <span className="round-number">{i + 1}</span>
                <div>
                  <h3>{r.title}</h3>
                  <span>
                    {[formatDate(r.date), r.time].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <select
                  aria-label={`Status of ${r.title}`}
                  value={r.status}
                  onChange={(e) =>
                    void onUpdateRound(r.id, {
                      status: e.target.value as Round["status"],
                    })
                  }
                >
                  <option>Upcoming</option>
                  <option>Completed</option>
                  <option>Skipped</option>
                </select>
                <button
                  type="button"
                  className="icon-button"
                  disabled={i === 0}
                  aria-label={`Move ${r.title} up`}
                  onClick={() => moveRound(i, i - 1)}
                >
                  <ArrowUp size={15} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  disabled={i === a.rounds.length - 1}
                  aria-label={`Move ${r.title} down`}
                  onClick={() => moveRound(i, i + 1)}
                >
                  <ArrowDown size={15} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Delete ${r.title}`}
                  onClick={() => {
                    if (confirm(`Delete ${r.title} and its notes?`))
                      void onDeleteRound(r.id);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              {completionRoundId === r.id && (
                <div className="round-completion-prompt" role="status">
                  <strong>Record the next action and round outcome</strong>
                  <button
                    type="button"
                    className="button small"
                    onClick={onFinishCompletion}
                  >
                    Done
                  </button>
                </div>
              )}
              <div className="form-grid">
                <label>
                  Round name
                  <input
                    key={`title-${r.id}-${r.title}`}
                    defaultValue={r.title}
                    onBlur={(e) => {
                      const title = e.target.value.trim();
                      e.target.value = title || r.title;
                      if (title && title !== r.title)
                        void onUpdateRound(r.id, { title });
                    }}
                  />
                </label>
                <label>
                  Scheduled date
                  <input
                    type="date"
                    key={`date-${r.id}-${r.date}`}
                    defaultValue={r.date}
                    onBlur={(e) => {
                      if (!e.target.value) e.target.value = r.date;
                      else if (e.target.value !== r.date)
                        void onUpdateRound(r.id, { date: e.target.value });
                    }}
                  />
                </label>
                <label>
                  Scheduled time
                  <input
                    type="time"
                    key={`time-${r.id}-${r.time ?? ""}`}
                    defaultValue={r.time ?? ""}
                    onBlur={(e) => {
                      if (e.target.value !== (r.time ?? ""))
                        void onUpdateRound(r.id, { time: e.target.value });
                    }}
                  />
                </label>
                <label>
                  Next action
                  <input
                    ref={
                      completionRoundId === r.id
                        ? completedRoundNextAction
                        : undefined
                    }
                    key={`next-${r.id}-${r.nextAction ?? ""}`}
                    defaultValue={r.nextAction ?? ""}
                    onBlur={(e) => {
                      if (e.target.value !== (r.nextAction ?? ""))
                        void onUpdateRound(r.id, { nextAction: e.target.value });
                    }}
                  />
                </label>
                <label>
                  Technical topics asked
                  <textarea
                    rows={3}
                    key={`topics-${r.id}-${r.technicalTopics ?? ""}`}
                    defaultValue={r.technicalTopics ?? ""}
                    onBlur={(e) => {
                      if (e.target.value !== (r.technicalTopics ?? ""))
                        void onUpdateRound(r.id, {
                          technicalTopics: e.target.value,
                        });
                    }}
                  />
                </label>
                <label>
                  Round outcome
                  <textarea
                    rows={3}
                    key={`round-outcome-${r.id}-${r.outcome ?? ""}`}
                    defaultValue={r.outcome ?? ""}
                    onBlur={(e) => {
                      if (e.target.value !== (r.outcome ?? ""))
                        void onUpdateRound(r.id, { outcome: e.target.value });
                    }}
                  />
                </label>
              </div>
              <div className="round-notes">
                {(
                  [
                    ["prep", "Preparation notes"],
                    ["notes", "Interview notes"],
                  ] as const
                ).map(([field, label]) => (
                  <button
                    key={field}
                    type="button"
                    className="button small"
                    onClick={(event) => {
                      noteOrigin.current = {
                        button: event.currentTarget,
                        scroll: window.scrollY,
                      };
                      setRoundNote({ roundId: r.id, field });
                    }}
                  >
                    <Pencil size={14} /> {label}
                  </button>
                ))}
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    downloadMarkdown(
                      `${noteFilename}-round-${i + 1}`,
                      exportRoundNotes(a, r, i),
                    )
                  }
                >
                  <Download size={14} /> Export round notes
                </button>
              </div>
            </section>
          ))}
          {!a.rounds.length && !addRound && (
            <Empty
              icon={CalendarDays}
              title="Prepare for what’s next"
              text="Add your first round to keep interview dates and notes together."
            />
          )}
        </section>
      </div>
      {roundNote && noteRound && (
        <div className="round-note-workspace">
          <button
            type="button"
            className="text-button"
            onClick={() => setRoundNote(null)}
          >
            <ChevronLeft size={16} /> Back to application
          </button>
          <h1 ref={noteHeading} tabIndex={-1}>
            {noteRound.title}
          </h1>
          <p>
            {a.company} · {a.role}
          </p>
          <MarkdownNote
            key={`${noteRound.id}-${roundNote.field}`}
            label={
              roundNote.field === "prep"
                ? "Preparation notes"
                : "Interview notes"
            }
            value={noteRound[roundNote.field]}
            filename={`${noteFilename}-round-${noteRoundIndex + 1}-${roundNote.field === "prep" ? "prep" : "interview"}`}
            onSave={(value) =>
              void onUpdateRound(noteRound.id, { [roundNote.field]: value })
            }
          />
        </div>
      )}
    </>
  );
}
