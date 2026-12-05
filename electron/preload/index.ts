import { contextBridge, ipcRenderer, webUtils } from "electron";
import {
  channels,
  type NudgeAPI,
  type ApplicationStatus,
  type CreateCompanyInput,
  type UpdateCompanyInput,
  type CreateApplicationInput,
  type UpdateApplicationInput,
  type CreateRoundInput,
  type UpdateRoundInput,
  type CreateBoardInput,
  type UpdateBoardInput,
  type DesktopSettings,
  type ParityApplicationDTO,
  type ParityBoardDTO,
  type ParityCompanyDTO,
  type ParityRoundDTO,
} from "../../src/shared/api";
import type { SaveResumeInput, UpdateInfo } from "../../src/desktop";

const api: NudgeAPI = {
  getAppInfo: () => ipcRenderer.invoke(channels.appInfo),
  onDataChanged: (listener) => {
    const handler = () => listener();
    ipcRenderer.on(channels.dataChanged, handler);
    return () => ipcRenderer.removeListener(channels.dataChanged, handler);
  },

  // Companies
  listCompanies: () => ipcRenderer.invoke(channels.companiesList),
  getCompany: (id: number) => ipcRenderer.invoke(channels.companiesGet, id),
  createCompany: (input: CreateCompanyInput) => ipcRenderer.invoke(channels.companiesCreate, input),
  updateCompany: (id: number, input: UpdateCompanyInput) =>
    ipcRenderer.invoke(channels.companiesUpdate, id, input),
  deleteCompany: (id: number) => ipcRenderer.invoke(channels.companiesDelete, id),

  // Applications
  listApplications: (filter) => ipcRenderer.invoke(channels.applicationsList, filter),
  getApplication: (id: number) => ipcRenderer.invoke(channels.applicationsGet, id),
  createApplication: (input: CreateApplicationInput) =>
    ipcRenderer.invoke(channels.applicationsCreate, input),
  updateApplication: (id: number, input: UpdateApplicationInput) =>
    ipcRenderer.invoke(channels.applicationsUpdate, id, input),
  deleteApplication: (id: number) => ipcRenderer.invoke(channels.applicationsDelete, id),

  // Rounds
  listRounds: (applicationId: number) =>
    ipcRenderer.invoke(channels.roundsListByApplication, applicationId),
  getRound: (id: number) => ipcRenderer.invoke(channels.roundsGet, id),
  createRound: (input: CreateRoundInput) => ipcRenderer.invoke(channels.roundsCreate, input),
  updateRound: (id: number, input: UpdateRoundInput) =>
    ipcRenderer.invoke(channels.roundsUpdate, id, input),
  deleteRound: (id: number) => ipcRenderer.invoke(channels.roundsDelete, id),

  // Boards
  listBoards: () => ipcRenderer.invoke(channels.boardsList),
  getBoard: (id: number) => ipcRenderer.invoke(channels.boardsGet, id),
  createBoard: (input: CreateBoardInput) => ipcRenderer.invoke(channels.boardsCreate, input),
  updateBoard: (id: number, input: UpdateBoardInput) =>
    ipcRenderer.invoke(channels.boardsUpdate, id, input),
  deleteBoard: (id: number) => ipcRenderer.invoke(channels.boardsDelete, id),

  // Parity workspace
  loadParityWorkspace: () => ipcRenderer.invoke(channels.parityLoad),
  updateDesktopSettings: (patch: Partial<DesktopSettings>) =>
    ipcRenderer.invoke(channels.parityUpdateSettings, patch),
  createParityApplication: (input: {
    company: string;
    role: string;
    stage: ApplicationStatus;
    applied?: string;
    location?: string;
    employment?: string;
    source?: string;
    url?: string;
  }) => ipcRenderer.invoke(channels.parityCreateApplication, input),
  updateParityApplication: (id: string, patch: Partial<ParityApplicationDTO>) =>
    ipcRenderer.invoke(channels.parityUpdateApplication, id, patch),
  softDeleteApplication: (id: string) =>
    ipcRenderer.invoke(channels.paritySoftDeleteApplication, id),
  restoreApplication: (id: string, expectedDeletedAt?: string) =>
    ipcRenderer.invoke(channels.parityRestoreApplication, id, expectedDeletedAt),
  purgeExpiredApplications: () => ipcRenderer.invoke(channels.parityPurgeExpired),
  updateParityCompany: (name: string, patch: Partial<ParityCompanyDTO>) =>
    ipcRenderer.invoke(channels.parityUpdateCompany, name, patch),
  createParityRound: (
    applicationId: string,
    input: { title: string; date: string; time?: string },
  ) => ipcRenderer.invoke(channels.parityCreateRound, applicationId, input),
  updateParityRound: (
    applicationId: string,
    roundId: string,
    patch: Partial<ParityRoundDTO>,
  ) => ipcRenderer.invoke(channels.parityUpdateRound, applicationId, roundId, patch),
  reorderParityRounds: (applicationId: string, orderedRoundIds: string[]) =>
    ipcRenderer.invoke(channels.parityReorderRounds, applicationId, orderedRoundIds),
  deleteParityRound: (applicationId: string, roundId: string) =>
    ipcRenderer.invoke(channels.parityDeleteRound, applicationId, roundId),
  createParityBoard: (input: { name: string; url: string; frequency: number }) =>
    ipcRenderer.invoke(channels.parityCreateBoard, input),
  updateParityBoard: (id: string, patch: Partial<ParityBoardDTO>) =>
    ipcRenderer.invoke(channels.parityUpdateBoard, id, patch),
  deleteParityBoard: (id: string) => ipcRenderer.invoke(channels.parityDeleteBoard, id),
  importParityWorkspace: (rawJson: string) =>
    ipcRenderer.invoke(channels.parityImportWorkspace, rawJson),
  clearParityWorkspace: () => ipcRenderer.invoke(channels.parityClearWorkspace),
};

contextBridge.exposeInMainWorld("hound", api);
contextBridge.exposeInMainWorld("nudge", api);

contextBridge.exposeInMainWorld("houndDesktop", {
  load: () => ipcRenderer.invoke("workspace:load"),
  save: (data: unknown) => ipcRenderer.invoke("workspace:save", data),
  setLogin: (enabled: boolean) => ipcRenderer.invoke("desktop:login", enabled),
  notify: (title: string, body: string) => ipcRenderer.send("desktop:notify", title, body),
  onDataChanged: api.onDataChanged,
  onQuickAdd: (listener: () => void) => {
    const handler = () => listener();
    ipcRenderer.on("desktop:quick-add", handler);
    return () => ipcRenderer.removeListener("desktop:quick-add", handler);
  },
  onNavigateRoute: (listener: (route: string) => void) => {
    const handler = (_event: any, route: string) => listener(route);
    ipcRenderer.on("navigate:route", handler);
    return () => ipcRenderer.removeListener("navigate:route", handler);
  },
  closeQuickAdd: () => ipcRenderer.send("quick-add:close"),
  openQuickAddDetails: (applicationId: number | string) =>
    ipcRenderer.send("quick-add:open-details", applicationId),
  openDataFolder: () => ipcRenderer.invoke("desktop:open-data-folder"),
  selectResumeFile: () => ipcRenderer.invoke("desktop:select-resume-file"),
  saveResumeFile: (input: SaveResumeInput) => ipcRenderer.invoke("desktop:save-resume-file", input),
  readResumeFile: (relativePath: string) => ipcRenderer.invoke("desktop:read-resume-file", relativePath),
  removeResumeFile: (relativePath: string) => ipcRenderer.invoke("desktop:remove-resume-file", relativePath),
  openResumesFolder: () => ipcRenderer.invoke("desktop:open-resumes-folder"),
  openPath: (targetPath: string) => ipcRenderer.invoke("desktop:open-path", targetPath),
  showItemInFolder: (targetPath: string) =>
    ipcRenderer.invoke("desktop:show-item-in-folder", targetPath),
  getResumesPath: () => ipcRenderer.invoke("desktop:get-resumes-path"),
  selectResumesFolder: () => ipcRenderer.invoke("desktop:select-resumes-folder"),
  setResumesPath: (newPath: string | null, copyExisting?: boolean) =>
    ipcRenderer.invoke("desktop:set-resumes-path", newPath, copyExisting),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return (file as any)?.path || "";
    }
  },
  checkUpdate: () => ipcRenderer.invoke("desktop:check-update"),
  openExternal: (url: string) => ipcRenderer.invoke("desktop:open-external", url),
  onUpdateAvailable: (listener: (info: UpdateInfo) => void) => {
    const handler = (_event: any, info: UpdateInfo) => listener(info);
    ipcRenderer.on("desktop:update-available", handler);
    return () => ipcRenderer.removeListener("desktop:update-available", handler);
  },
});
