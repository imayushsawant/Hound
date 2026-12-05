import { useEffect, useState } from "react";
import { HoundMark } from "./hound-mark";
import {
  Bell,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  Clock3,
  JobBoardsIcon,
  OverviewIcon,
  StackSimple,
} from "./hound-icons";
import type { Act } from "./kit/act";
import { Badge } from "./kit/controls/Badge";
import { Collapse } from "./kit/motion/Collapse";
import { Card } from "./kit/parts/Card";
import { Row } from "./kit/parts/Row";
import { Stage } from "./kit/stage";
import { Bar, Window } from "./kit/window";
import "./onboarding-preview.css";

type Scene = { step: "opening" | "saved" | "next-action" };
const initial: Scene = { step: "opening" };
const poster: Scene = { step: "next-action" };

// Adapted from payout-flow's cursorless reveal and held result.
async function showWorkspace(act: Act<Scene>) {
  await act.wait(850);
  await act.set({ step: "saved" });
  act.mark("saved");
  await act.wait(950);
  await act.set(poster);
  act.mark("next-action");
  await act.wait(1700);
}

function PreviewSidebar() {
  return (
    <div className="onboarding-preview-sidebar">
      <HoundMark />
      <span>
        <OverviewIcon size={16} weight="duotone" />
      </span>
      <span className="onboarding-preview-nav-current">
        <StackSimple size={16} />
      </span>
      <span>
        <CalendarDays size={16} />
      </span>
      <span>
        <Building2 size={16} />
      </span>
      <span>
        <JobBoardsIcon size={16} weight="duotone" />
      </span>
    </div>
  );
}

function ApplicationMark() {
  return (
    <span className="onboarding-preview-mark">
      <BriefcaseBusiness size={16} />
    </span>
  );
}

export function OnboardingPreview() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <figure
      className="onboarding-preview"
      id="onboarding-preview"
      aria-label="Workspace preview of a saved role and its next action"
    >
      <figcaption>Workspace preview</figcaption>
      <div className="onboarding-preview-frame" aria-hidden="true" inert>
        {mounted && (
          <Stage<Scene>
            width={552}
            height={362}
            compact={{ below: 496, width: 358, height: 310 }}
            play="once"
            greys="cool"
            accent="var(--workspace-accent)"
            tokens={{
              "--ss-font": '"DM Sans", Arial, sans-serif',
              "--ss-text": "var(--workspace-muted)",
              "--ss-text-strong": "var(--workspace-text)",
              "--ss-line": "var(--workspace-border)",
            }}
            initial={initial}
            poster={poster}
            script={showWorkspace}
          >
            {({ step }, _rect, layout) => {
              const wide = layout === "wide";
              return (
                <Window
                  className="onboarding-preview-window"
                  title={wide ? "Workspace" : "Hound"}
                  sidebar={wide ? <PreviewSidebar /> : undefined}
                  sidebarWidth={74}
                  toolbar={<Bell size={16} />}
                  lights="grey"
                >
                  <div className="onboarding-preview-content">
                    <h2>Applications</h2>
                    <div>
                      <Collapse
                        className="onboarding-preview-saved-reveal"
                        open={step !== "opening"}
                      >
                        <Row
                          pad={10}
                          lead={<ApplicationMark />}
                          title="Product Designer"
                          subtitle="Northstar Studio"
                          meta={<Badge tone="accent">Saved</Badge>}
                          selected
                        />
                      </Collapse>
                      <Collapse
                        className="onboarding-preview-note-reveal"
                        open={step === "next-action"}
                      >
                        <div className="onboarding-preview-note-spacing">
                          <Card
                            pad="small"
                            gap={4}
                            tone="sunken"
                            className="onboarding-preview-note"
                          >
                            <span>
                              <Clock3 size={14} /> Next action
                            </span>
                            <strong>Review the posting</strong>
                          </Card>
                        </div>
                      </Collapse>
                    </div>
                    <div>
                      <Row
                        pad={10}
                        lead={<ApplicationMark />}
                        title="Data Analyst"
                        subtitle="Fieldwork"
                        meta={<Badge>Applied</Badge>}
                      />
                      {wide && (
                        <Row
                          pad={10}
                          lead={<ApplicationMark />}
                          title="Software Engineer"
                          subtitle="Finch Labs"
                          meta={<Badge>Interview</Badge>}
                        />
                      )}
                      {[98, 74, 88].map((width) => (
                        <Row
                          key={width}
                          pad={10}
                          lead={<Bar w={28} h={28} r={7} tone={1} />}
                          title={<Bar w={width} h={7} tone={2} />}
                          subtitle={<Bar w={width - 23} h={6} tone={1} />}
                        />
                      ))}
                    </div>
                  </div>
                </Window>
              );
            }}
          </Stage>
        )}
      </div>
    </figure>
  );
}
