import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Building2, CalendarDays, X } from "./hound-icons";
import { clsx } from "../lib/clsx";
import { companyFavicon } from "../lib/company-logo";
import { day, stages, type Company, type Round, type Stage } from "../lib/domain";

export const CompanyDirectory = createContext<Company[]>([]);

export function openSafeExternal(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  if (window.houndDesktop?.openExternal) {
    void window.houndDesktop.openExternal(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export function Logo({ name }: { name: string }) {
  const companies = useContext(CompanyDirectory);
  const source = companyFavicon(
    companies.find((company) => company.name === name),
  );
  const [failedSource, setFailedSource] = useState("");

  return (
    <span className="company-logo">
      {source && failedSource !== source ? (
        <img
          src={source}
          alt=""
          className="company-favicon"
          referrerPolicy="no-referrer"
          onError={() => setFailedSource(source)}
        />
      ) : (
        <Building2 size={18} />
      )}
    </span>
  );
}

export function StageSelect({
  stage,
  label,
  onChange,
}: {
  stage: Stage;
  label: string;
  onChange: (stage: Stage) => void;
}) {
  return (
    <select
      className={clsx("stage-select", stage.toLowerCase())}
      aria-label={label}
      value={stage}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => onChange(event.target.value as Stage)}
    >
      {stages.map((option) => (
        <option key={option}>{option}</option>
      ))}
    </select>
  );
}

export function RoundStatusSelect({
  round,
  onChange,
}: {
  round: Round;
  onChange: (status: Round["status"]) => void;
}) {
  return (
    <select
      className="round-status-select"
      aria-label={`Status of ${round.title}`}
      title={round.title}
      value={round.status}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => onChange(event.target.value as Round["status"])}
    >
      <option>Upcoming</option>
      <option>Completed</option>
      <option>Skipped</option>
    </select>
  );
}

export function downloadBlob(data: Blob, name: string) {
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Empty({
  icon: Icon,
  title,
  text,
  action,
}: {
  icon: typeof CalendarDays;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <Icon size={28} />
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

export function ApplicationStatusFields({ firstRun }: { firstRun: boolean }) {
  const [stage, setStage] = useState<Stage>(firstRun ? "Saved" : "Applied");
  const hideAppliedDate = firstRun && stage === "Saved";
  return (
    <div className="form-grid">
      <label>
        Status
        <select
          name="stage"
          value={stage}
          onChange={(event) => setStage(event.currentTarget.value as Stage)}
        >
          {stages.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </label>
      <label hidden={hideAppliedDate}>
        Applied date
        <input
          name="applied"
          type="date"
          defaultValue={day()}
          disabled={hideAppliedDate}
        />
      </label>
    </div>
  );
}

export function Dialog({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = setTimeout(
      () =>
        ref.current
          ?.querySelector<HTMLElement>("input, button, select, textarea")
          ?.focus(),
      0,
    );
    const listener = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
      if (e.key === "Tab") {
        const elements = Array.from(
          ref.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input, select, textarea, a[href], summary, [tabindex="0"]',
          ) || [],
        ).filter((el) => el.getClientRects().length > 0);
        if (!elements.length) return;
        const first = elements[0],
          last = elements[elements.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", listener);
    return () => {
      clearTimeout(timer);
      document.body.style.overflow = old;
      document.removeEventListener("keydown", listener);
      previous?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="dialog"
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
      >
        <div className="dialog-heading">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description && <p id={descriptionId}>{description}</p>}
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
