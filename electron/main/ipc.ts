import type { Repository } from "./db/repository.ts";
import { channels } from "../../src/shared/api.ts";
import type {
  ApplicationStatus,
  CreateCompanyInput,
  UpdateCompanyInput,
  CreateApplicationInput,
  UpdateApplicationInput,
  CreateRoundInput,
  UpdateRoundInput,
  CreateBoardInput,
  UpdateBoardInput,
  DesktopSettings,
  ParityApplicationDTO,
  ParityBoardDTO,
  ParityCompanyDTO,
  ParityRoundDTO,
} from "../../src/shared/api.ts";

export function registerDataIpcHandlers(
  ipcMain: Electron.IpcMain,
  repository: Repository,
  trusted: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void,
  onSettingsUpdated?: (settings: DesktopSettings) => void,
) {
  // Companies
  ipcMain.handle(channels.companiesList, (event) => {
    trusted(event);
    return repository.listCompanies();
  });

  ipcMain.handle(channels.companiesGet, (event, id: number) => {
    trusted(event);
    return repository.getCompany(id);
  });

  ipcMain.handle(channels.companiesCreate, (event, input: CreateCompanyInput) => {
    trusted(event);
    return repository.createCompany(input);
  });

  ipcMain.handle(channels.companiesUpdate, (event, id: number, input: UpdateCompanyInput) => {
    trusted(event);
    return repository.updateCompany(id, input);
  });

  ipcMain.handle(channels.companiesDelete, (event, id: number) => {
    trusted(event);
    return repository.deleteCompany(id);
  });

  // Applications
  ipcMain.handle(channels.applicationsList, (event, filter?: { companyId?: number; status?: string }) => {
    trusted(event);
    return repository.listApplications(filter);
  });

  ipcMain.handle(channels.applicationsGet, (event, id: number) => {
    trusted(event);
    return repository.getApplication(id);
  });

  ipcMain.handle(channels.applicationsCreate, (event, input: CreateApplicationInput) => {
    trusted(event);
    return repository.createApplication(input);
  });

  ipcMain.handle(channels.applicationsUpdate, (event, id: number, input: UpdateApplicationInput) => {
    trusted(event);
    return repository.updateApplication(id, input);
  });

  ipcMain.handle(channels.applicationsDelete, (event, id: number) => {
    trusted(event);
    return repository.deleteApplication(id);
  });

  // Rounds
  ipcMain.handle(channels.roundsListByApplication, (event, applicationId: number) => {
    trusted(event);
    return repository.listRounds(applicationId);
  });

  ipcMain.handle(channels.roundsGet, (event, id: number) => {
    trusted(event);
    return repository.getRound(id);
  });

  ipcMain.handle(channels.roundsCreate, (event, input: CreateRoundInput) => {
    trusted(event);
    return repository.createRound(input);
  });

  ipcMain.handle(channels.roundsUpdate, (event, id: number, input: UpdateRoundInput) => {
    trusted(event);
    return repository.updateRound(id, input);
  });

  ipcMain.handle(channels.roundsDelete, (event, id: number) => {
    trusted(event);
    return repository.deleteRound(id);
  });

  // Boards
  ipcMain.handle(channels.boardsList, (event) => {
    trusted(event);
    return repository.listBoards();
  });

  ipcMain.handle(channels.boardsGet, (event, id: number) => {
    trusted(event);
    return repository.getBoard(id);
  });

  ipcMain.handle(channels.boardsCreate, (event, input: CreateBoardInput) => {
    trusted(event);
    return repository.createBoard(input);
  });

  ipcMain.handle(channels.boardsUpdate, (event, id: number, input: UpdateBoardInput) => {
    trusted(event);
    return repository.updateBoard(id, input);
  });

  ipcMain.handle(channels.boardsDelete, (event, id: number) => {
    trusted(event);
    return repository.deleteBoard(id);
  });

  // Parity workspace operations
  ipcMain.handle(channels.parityLoad, (event) => {
    trusted(event);
    repository.purgeExpiredApplications();
    return repository.loadParityWorkspace();
  });

  ipcMain.handle(channels.parityUpdateSettings, (event, patch: Partial<DesktopSettings>) => {
    trusted(event);
    const updated = repository.updateDesktopSettings(patch);
    onSettingsUpdated?.(updated);
    return updated;
  });

  ipcMain.handle(
    channels.parityCreateApplication,
    (
      event,
      input: {
        company: string;
        role: string;
        stage: ApplicationStatus;
        applied?: string;
        location?: string;
        employment?: string;
        source?: string;
        url?: string;
      },
    ) => {
      trusted(event);
      return repository.createParityApplication(input);
    },
  );

  ipcMain.handle(
    channels.parityUpdateApplication,
    (event, id: string, patch: Partial<ParityApplicationDTO>) => {
      trusted(event);
      return repository.updateParityApplication(id, patch);
    },
  );

  ipcMain.handle(channels.paritySoftDeleteApplication, (event, id: string) => {
    trusted(event);
    return repository.softDeleteApplication(id);
  });

  ipcMain.handle(
    channels.parityRestoreApplication,
    (event, id: string, expectedDeletedAt?: string) => {
      trusted(event);
      return repository.restoreApplication(id, expectedDeletedAt);
    },
  );

  ipcMain.handle(channels.parityPurgeExpired, (event) => {
    trusted(event);
    return repository.purgeExpiredApplications();
  });

  ipcMain.handle(
    channels.parityUpdateCompany,
    (event, name: string, patch: Partial<ParityCompanyDTO>) => {
      trusted(event);
      return repository.updateParityCompany(name, patch);
    },
  );

  ipcMain.handle(
    channels.parityCreateRound,
    (event, applicationId: string, input: { title: string; date: string; time?: string }) => {
      trusted(event);
      return repository.createParityRound(applicationId, input);
    },
  );

  ipcMain.handle(
    channels.parityUpdateRound,
    (event, applicationId: string, roundId: string, patch: Partial<ParityRoundDTO>) => {
      trusted(event);
      return repository.updateParityRound(applicationId, roundId, patch);
    },
  );

  ipcMain.handle(
    channels.parityReorderRounds,
    (event, applicationId: string, orderedRoundIds: string[]) => {
      trusted(event);
      return repository.reorderParityRounds(applicationId, orderedRoundIds);
    },
  );

  ipcMain.handle(
    channels.parityDeleteRound,
    (event, applicationId: string, roundId: string) => {
      trusted(event);
      return repository.deleteParityRound(applicationId, roundId);
    },
  );

  ipcMain.handle(
    channels.parityCreateBoard,
    (event, input: { name: string; url: string; frequency: number }) => {
      trusted(event);
      return repository.createParityBoard(input);
    },
  );

  ipcMain.handle(
    channels.parityUpdateBoard,
    (event, id: string, patch: Partial<ParityBoardDTO>) => {
      trusted(event);
      return repository.updateParityBoard(id, patch);
    },
  );

  ipcMain.handle(channels.parityDeleteBoard, (event, id: string) => {
    trusted(event);
    return repository.deleteParityBoard(id);
  });

  ipcMain.handle(channels.parityImportWorkspace, (event, rawJson: string) => {
    trusted(event);
    const res = repository.importParityWorkspace(rawJson);
    if (res.ok) {
      onSettingsUpdated?.(repository.getDesktopSettings());
    }
    return res;
  });

  ipcMain.handle(channels.parityClearWorkspace, (event) => {
    trusted(event);
    return repository.clearParityWorkspace();
  });
}
