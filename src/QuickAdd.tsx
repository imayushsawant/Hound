import { useEffect, useState, type FormEvent } from "react";
import { ApplicationStatuses, type ApplicationStatus, type Company } from "./shared/api";
import { ChevronRight, Check, X } from "./components/hound-icons";
import { HoundMark } from "./components/hound-mark";

interface CreatedApplicationInfo {
  id: number | string;
  company: string;
  role: string;
  status: ApplicationStatus;
}

export function QuickAdd() {
  const [company, setCompany] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState<ApplicationStatus>("Applied");
  const [companies, setCompanies] = useState<Company[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [createdApp, setCreatedApp] = useState<CreatedApplicationInfo | null>(null);

  const handleClose = () => {
    window.houndDesktop?.closeQuickAdd?.();
  };

  const handleAddMoreDetails = (appId: number | string) => {
    if (window.houndDesktop?.openQuickAddDetails) {
      window.houndDesktop.openQuickAddDetails(appId);
    } else {
      window.location.hash = `/applications/${appId}`;
    }
  };

  useEffect(() => {
    window.hound?.listCompanies().then(setCompanies).catch(() => {});

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleClose();
        return;
      }

      if (createdApp) {
        if (e.key === "Enter" && !e.shiftKey) {
          if (document.activeElement?.tagName === "BUTTON") return;
          e.preventDefault();
          handleClose();
        } else if (e.key.toLowerCase() === "d" && !e.ctrlKey && !e.altKey && !e.metaKey) {
          e.preventDefault();
          handleAddMoreDetails(createdApp.id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [createdApp]);

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    const compName = company.trim();
    const roleName = role.trim();
    if (!compName || !roleName || submitting) return;

    setSubmitting(true);
    try {
      let createdId: number | string = Date.now();
      if (window.hound?.createParityApplication) {
        const created = await window.hound.createParityApplication({
          company: compName,
          role: roleName,
          stage: status,
          applied: status === "Saved" ? "" : new Date().toISOString().slice(0, 10),
        });
        if (created?.id) createdId = created.id;
      } else if (window.nudge?.createApplication) {
        const created = await window.nudge.createApplication({
          company_name: compName,
          role: roleName,
          status,
        });
        if (created?.id) createdId = created.id;
      }
      setCreatedApp({
        id: createdId,
        company: compName,
        role: roleName,
        status,
      });
    } catch (err) {
      console.error("Quick add failed:", err);
    } finally {
      setSubmitting(false);
    }
  };

  const header = (
    <div
      style={
        {
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "12px",
          paddingBottom: "8px",
          borderBottom: "1px solid #dce4f1",
          WebkitAppRegion: "drag",
        } as any
      }
    >
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <HoundMark />
        <span style={{ fontSize: "15px", fontWeight: 700, fontFamily: '"Manrope", sans-serif' }}>
          Quick Add Application
        </span>
      </div>
      <button
        type="button"
        onClick={handleClose}
        style={
          {
            background: "transparent",
            border: "none",
            cursor: "pointer",
            color: "#52617a",
            display: "flex",
            alignItems: "center",
            padding: "4px",
            WebkitAppRegion: "no-drag",
          } as any
        }
        title="Close (Esc)"
        aria-label="Close"
      >
        <X size={16} />
      </button>
    </div>
  );

  if (createdApp) {
    return (
      <div className="quick-add-window">
        {header}
        <div className="quick-add-success-body">
          <div className="quick-add-success-icon">
            <Check size={22} />
          </div>

          <h2 className="quick-add-success-title">Application created</h2>
          <p className="quick-add-success-subtitle">
            Keep the momentum going. Choose your next step:
          </p>

          <div className="quick-add-summary-card">
            <div style={{ overflow: "hidden", textOverflow: "ellipsis", marginRight: "12px" }}>
              <div className="quick-add-summary-company">{createdApp.company}</div>
              <div className="quick-add-summary-role">{createdApp.role}</div>
            </div>
            <span className="quick-add-summary-status">{createdApp.status}</span>
          </div>

          <div className="quick-add-actions">
            <button
              type="button"
              className="quick-add-btn-secondary"
              onClick={handleClose}
              autoFocus
            >
              Proceed
            </button>
            <button
              type="button"
              className="quick-add-btn-primary"
              onClick={() => handleAddMoreDetails(createdApp.id)}
            >
              Add more details
              <ChevronRight size={14} />
            </button>
          </div>

          <div className="quick-add-footer-hint">
            Press <kbd>Enter</kbd> or <kbd>Esc</kbd> to proceed · Press <kbd>D</kbd> to add details
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="quick-add-window">
      {header}
      <form
        onSubmit={handleSubmit}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "10px",
          flex: 1,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
          <label
            htmlFor="quick-company"
            style={{ fontSize: "13px", fontWeight: 600, color: "#17243a" }}
          >
            Company
          </label>
          <input
            id="quick-company"
            list="quick-add-company-list"
            required
            autoFocus
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="e.g. Northstar"
            className="quick-add-input"
          />
          <datalist id="quick-add-company-list">
            {companies.map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
          <label
            htmlFor="quick-role"
            style={{ fontSize: "13px", fontWeight: 600, color: "#17243a" }}
          >
            Role
          </label>
          <input
            id="quick-role"
            required
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="e.g. Product Designer"
            className="quick-add-input"
          />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
          <label
            htmlFor="quick-status"
            style={{ fontSize: "13px", fontWeight: 600, color: "#17243a" }}
          >
            Status
          </label>
          <select
            id="quick-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as ApplicationStatus)}
            className="quick-add-select"
          >
            {ApplicationStatuses.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginTop: "auto",
            paddingTop: "8px",
          }}
        >
          <span className="quick-add-footer-hint" style={{ marginTop: 0 }}>
            Press <kbd>Enter</kbd> to save · <kbd>Esc</kbd> to close
          </span>
          <button
            type="submit"
            disabled={submitting || !company.trim() || !role.trim()}
            className="quick-add-btn-primary"
            style={{
              opacity: submitting || !company.trim() || !role.trim() ? 0.6 : 1,
            }}
          >
            <Check size={15} />
            {submitting ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}
