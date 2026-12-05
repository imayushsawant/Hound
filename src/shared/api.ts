export const ApplicationStatuses = [
  "Saved",
  "Applied",
  "Screening",
  "OA",
  "Interview",
  "Offer",
  "Rejected",
  "Ghosted",
  "Withdrawn",
] as const;

export type ApplicationStatus = (typeof ApplicationStatuses)[number];

export const WorkModes = ["internship", "full-time"] as const;
export type WorkMode = (typeof WorkModes)[number];

export const RoundStatuses = ["upcoming", "done", "skipped"] as const;
export type RoundStatus = (typeof RoundStatuses)[number];

export const APPLICATION_SOURCE_GROUPS = [
  {
    category: "Popular Job Platforms",
    sources: [
      "LinkedIn",
      "Naukri",
      "Internshala",
      "Wellfound",
      "Indeed",
      "Glassdoor",
      "Instahyre",
      "Cutshort",
    ],
  },
  {
    category: "Direct & Portals",
    sources: [
      "Career portal",
      "Company website",
      "Job board",
    ],
  },
  {
    category: "Messaging & Channels",
    sources: [
      "WhatsApp channels",
      "Telegram channels",
      "Discord community",
    ],
  },
  {
    category: "Network & Outreach",
    sources: [
      "Referral",
      "Recruiter outreach",
      "Cold outreach",
      "Campus placement",
    ],
  },
] as const;

export const ALL_PRESET_SOURCES: string[] = APPLICATION_SOURCE_GROUPS.flatMap(
  (group) => group.sources
);

export function matchPresetSource(val: string | null | undefined): string | null {
  if (!val || !val.trim()) return null;
  const clean = val.trim().toLowerCase();

  const found = ALL_PRESET_SOURCES.find((s) => s.toLowerCase() === clean);
  if (found) return found;

  if (clean === "nokri" || clean === "naukri.com") return "Naukri";
  if (clean.includes("whatsapp")) return "WhatsApp channels";
  if (clean.includes("telegram")) return "Telegram channels";
  if (clean.includes("career") || clean.includes("careers")) return "Career portal";
  if (clean.includes("angellist")) return "Wellfound";
  if (clean.includes("recruiter")) return "Recruiter outreach";
  if (clean.includes("referral")) return "Referral";
  if (clean.includes("internshala")) return "Internshala";
  if (clean.includes("linkedin")) return "LinkedIn";
  if (clean.includes("website")) return "Company website";
  if (clean.includes("board")) return "Job board";

  return null;
}


export interface Company {
  id: number;
  name: string;
  overview: string | null;
  notes: string | null;
  created_at: string;
  updated_at?: string;
  external_key?: string | null;
  domain?: string;
  color?: string;
}

export interface Application {
  id: number;
  company_id: number;
  role: string;
  status: ApplicationStatus;
  location: string | null;
  work_mode: WorkMode | null;
  employment?: string | null;
  work_mode_v2?: string | null;
  compensation?: string | null;
  notes?: string | null;
  outcome?: string | null;
  deleted_at?: string | null;
  source: string | null;
  posting_url: string | null;
  applied_date: string | null;
  resume_used: string | null;
  next_action_override: string | null;
  offer_package: string | null;
  joining_date: string | null;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
  next_action?: string;
  company_name?: string;
  technical_topics?: string;
  follow_up_done?: number;
}

export interface Round {
  id: number;
  application_id: number;
  position: number;
  type: string;
  title: string | null;
  scheduled_date: string | null;
  scheduled_time?: string | null;
  status: RoundStatus;
  next_action: string | null;
  resume_used: string | null;
  prep_notes_md: string | null;
  interview_notes_md: string | null;
  topics_asked: string | null;
  outcome?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Board {
  id: number;
  name: string;
  url: string | null;
  check_every_days: number;
  last_checked_at: string | null;
}

export interface CreateCompanyInput {
  name: string;
  overview?: string | null;
  notes?: string | null;
  domain?: string;
}

export interface UpdateCompanyInput {
  name?: string;
  overview?: string | null;
  notes?: string | null;
  domain?: string;
  touchApplications?: boolean;
}

export interface CreateApplicationInput {
  company_id?: number;
  company_name?: string;
  role: string;
  status?: ApplicationStatus;
  location?: string | null;
  work_mode?: WorkMode | null;
  employment?: string | null;
  work_mode_v2?: string | null;
  compensation?: string | null;
  notes?: string | null;
  outcome?: string | null;
  source?: string | null;
  posting_url?: string | null;
  applied_date?: string | null;
  resume_used?: string | null;
  next_action_override?: string | null;
  offer_package?: string | null;
  joining_date?: string | null;
  rejection_reason?: string | null;
}

export interface UpdateApplicationInput {
  company_id?: number;
  role?: string;
  status?: ApplicationStatus;
  location?: string | null;
  work_mode?: WorkMode | null;
  employment?: string | null;
  work_mode_v2?: string | null;
  compensation?: string | null;
  notes?: string | null;
  outcome?: string | null;
  deleted_at?: string | null;
  source?: string | null;
  posting_url?: string | null;
  applied_date?: string | null;
  resume_used?: string | null;
  next_action_override?: string | null;
  offer_package?: string | null;
  joining_date?: string | null;
  rejection_reason?: string | null;
  follow_up_done?: boolean;
  touch_updated?: boolean;
}

export interface CreateRoundInput {
  application_id: number;
  position?: number;
  type: string;
  title?: string | null;
  scheduled_date?: string | null;
  scheduled_time?: string | null;
  status?: RoundStatus;
  next_action?: string | null;
  resume_used?: string | null;
  prep_notes_md?: string | null;
  interview_notes_md?: string | null;
  topics_asked?: string | null;
  outcome?: string | null;
}

export interface UpdateRoundInput {
  position?: number;
  type?: string;
  title?: string | null;
  scheduled_date?: string | null;
  scheduled_time?: string | null;
  status?: RoundStatus;
  next_action?: string | null;
  resume_used?: string | null;
  prep_notes_md?: string | null;
  interview_notes_md?: string | null;
  topics_asked?: string | null;
  outcome?: string | null;
}

export interface CreateBoardInput {
  name: string;
  url?: string | null;
  check_every_days: number;
  last_checked_at?: string | null;
}

export interface UpdateBoardInput {
  name?: string;
  url?: string | null;
  check_every_days?: number;
  last_checked_at?: string | null;
}

export interface DesktopSettings {
  name: string;
  country: string;
  followUpDays: number;
  notifications: boolean;
  launchOnLogin: boolean;
  schedulerEnabled: boolean;
  resumesPath?: string;
  theme?: "light" | "dark";
  sidebarCollapsed?: boolean;
  onboardingComplete?: boolean;
  roleFamilies?: string[];
  firstActionHintDismissed?: boolean;
}

export interface ParityRoundDTO {
  id: string;
  title: string;
  date: string;
  status: "Upcoming" | "Completed" | "Skipped";
  time?: string;
  nextAction?: string;
  technicalTopics?: string;
  outcome?: string;
  prep: string;
  notes: string;
  type?: string;
  resume?: string;
}

export interface ParityApplicationDTO {
  id: string;
  company: string;
  role: string;
  stage: ApplicationStatus;
  location: string;
  source: string;
  url: string;
  applied: string;
  updated: string;
  deletedAt?: string | null;
  employment: string;
  workMode?: string;
  compensation?: string;
  outcome?: string;
  nextAction: string;
  followUpDone: boolean;
  resumeId: string | null;
  resumeName: string;
  notes: string;
  offer: string;
  joining?: string;
  rejection: string;
  rounds: ParityRoundDTO[];
}

export interface ParityCompanyDTO {
  name: string;
  domain: string;
  overview: string;
  notes: string;
}

export interface ParityBoardDTO {
  id: string;
  name: string;
  url: string;
  frequency: number;
  checked: string;
}

export interface ParityWorkspaceDTO {
  version: 1;
  applications: ParityApplicationDTO[];
  companies: ParityCompanyDTO[];
  boards: ParityBoardDTO[];
  settings: DesktopSettings;
  demo: false;
}

export const channels = {
  appInfo: "app:info",
  dataChanged: "data:changed",

  // Companies CRUD
  companiesList: "db:companies:list",
  companiesGet: "db:companies:get",
  companiesCreate: "db:companies:create",
  companiesUpdate: "db:companies:update",
  companiesDelete: "db:companies:delete",

  // Applications CRUD
  applicationsList: "db:applications:list",
  applicationsGet: "db:applications:get",
  applicationsCreate: "db:applications:create",
  applicationsUpdate: "db:applications:update",
  applicationsDelete: "db:applications:delete",

  // Rounds CRUD
  roundsListByApplication: "db:rounds:list-by-application",
  roundsGet: "db:rounds:get",
  roundsCreate: "db:rounds:create",
  roundsUpdate: "db:rounds:update",
  roundsDelete: "db:rounds:delete",

  // Boards CRUD
  boardsList: "db:boards:list",
  boardsGet: "db:boards:get",
  boardsCreate: "db:boards:create",
  boardsUpdate: "db:boards:update",
  boardsDelete: "db:boards:delete",

  // Parity workspace & lifecycle
  parityLoad: "parity:load",
  parityUpdateSettings: "parity:update-settings",
  parityCreateApplication: "parity:create-application",
  parityUpdateApplication: "parity:update-application",
  paritySoftDeleteApplication: "parity:soft-delete-application",
  parityRestoreApplication: "parity:restore-application",
  parityPurgeExpired: "parity:purge-expired",
  parityUpdateCompany: "parity:update-company",
  parityCreateRound: "parity:create-round",
  parityUpdateRound: "parity:update-round",
  parityReorderRounds: "parity:reorder-rounds",
  parityDeleteRound: "parity:delete-round",
  parityCreateBoard: "parity:create-board",
  parityUpdateBoard: "parity:update-board",
  parityDeleteBoard: "parity:delete-board",
  parityImportWorkspace: "parity:import-workspace",
  parityClearWorkspace: "parity:clear-workspace",
} as const;

export interface AppInfo {
  name: string;
  version: string;
  database: { ready: true; schemaVersion: number };
}

export interface HoundAPI {
  getAppInfo(): Promise<AppInfo>;
  onDataChanged(listener: () => void): () => void;

  // Companies
  listCompanies(): Promise<Company[]>;
  getCompany(id: number): Promise<Company | null>;
  createCompany(input: CreateCompanyInput): Promise<Company>;
  updateCompany(id: number, input: UpdateCompanyInput): Promise<Company>;
  deleteCompany(id: number): Promise<boolean>;

  // Applications
  listApplications(filter?: { companyId?: number; status?: string }): Promise<Application[]>;
  getApplication(id: number): Promise<Application | null>;
  createApplication(input: CreateApplicationInput): Promise<Application>;
  updateApplication(id: number, input: UpdateApplicationInput): Promise<Application>;
  deleteApplication(id: number): Promise<boolean>;

  // Rounds
  listRounds(applicationId: number): Promise<Round[]>;
  getRound(id: number): Promise<Round | null>;
  createRound(input: CreateRoundInput): Promise<Round>;
  updateRound(id: number, input: UpdateRoundInput): Promise<Round>;
  deleteRound(id: number): Promise<boolean>;

  // Boards
  listBoards(): Promise<Board[]>;
  getBoard(id: number): Promise<Board | null>;
  createBoard(input: CreateBoardInput): Promise<Board>;
  updateBoard(id: number, input: UpdateBoardInput): Promise<Board>;
  deleteBoard(id: number): Promise<boolean>;

  // Parity mutations
  loadParityWorkspace(): Promise<ParityWorkspaceDTO>;
  updateDesktopSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>;
  createParityApplication(input: {
    company: string;
    role: string;
    stage: ApplicationStatus;
    applied?: string;
    location?: string;
    employment?: string;
    source?: string;
    url?: string;
  }): Promise<ParityApplicationDTO>;
  updateParityApplication(id: string, patch: Partial<ParityApplicationDTO>): Promise<ParityApplicationDTO>;
  softDeleteApplication(id: string): Promise<boolean>;
  restoreApplication(id: string, expectedDeletedAt?: string): Promise<{ ok: boolean; expired?: boolean }>;
  purgeExpiredApplications(): Promise<number>;
  updateParityCompany(name: string, patch: Partial<ParityCompanyDTO>): Promise<ParityCompanyDTO>;
  createParityRound(applicationId: string, input: {
    title: string;
    date: string;
    time?: string;
  }): Promise<ParityApplicationDTO>;
  updateParityRound(applicationId: string, roundId: string, patch: Partial<ParityRoundDTO>): Promise<ParityRoundDTO>;
  reorderParityRounds(applicationId: string, orderedRoundIds: string[]): Promise<ParityRoundDTO[]>;
  deleteParityRound(applicationId: string, roundId: string): Promise<boolean>;
  createParityBoard(input: { name: string; url: string; frequency: number }): Promise<ParityBoardDTO>;
  updateParityBoard(id: string, patch: Partial<ParityBoardDTO>): Promise<ParityBoardDTO>;
  deleteParityBoard(id: string): Promise<boolean>;
  importParityWorkspace(rawJson: string): Promise<{ ok: boolean; format: "web" | "desktop"; error?: string }>;
  clearParityWorkspace(): Promise<boolean>;
}

export type NudgeAPI = HoundAPI;
