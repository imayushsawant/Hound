import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, normalize, relative, resolve } from "node:path";
import {
  buildApplicationFolderName,
  sanitizeFileName,
  sanitizeFolderName,
} from "../../src/shared/resumes.ts";

export const RESUME_SIZE_LIMIT = 10 * 1024 * 1024;

export function getResumeContentType(fileName: string): string | null {
  const ext = fileName.match(/\.([a-z]+)$/i)?.[1].toLowerCase();
  if (ext === "pdf") return "application/pdf";
  if (ext === "doc") return "application/msword";
  if (ext === "docx") {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  return null;
}

export interface SaveResumeInput {
  companyName: string;
  role: string;
  date?: string;
  sourcePath?: string;
  fileName?: string;
  fileBuffer?: ArrayBuffer | Uint8Array;
}

export interface SaveResumeResult {
  success: boolean;
  relativePath: string;
  fileName: string;
  folderPath: string;
  fullPath: string;
  error?: string;
}

export interface ReadResumeResult {
  success: boolean;
  data?: Uint8Array;
  fileName?: string;
  mimeType?: string;
  error?: string;
}

export interface ResumesPathInfo {
  currentPath: string;
  defaultPath: string;
  isCustom: boolean;
}

export function getDefaultResumesRootDir(userDataPath: string): string {
  return join(userDataPath, "resumes");
}

export function getResumesRootDir(userDataPath: string, customPath?: string | null): string {
  const root =
    customPath && customPath.trim()
      ? resolve(customPath.trim())
      : getDefaultResumesRootDir(userDataPath);
  if (!existsSync(root)) {
    mkdirSync(root, { recursive: true });
  }
  return root;
}

export function getResumesPathInfo(userDataPath: string, customPath?: string | null): ResumesPathInfo {
  const defaultPath = getDefaultResumesRootDir(userDataPath);
  const currentPath = getResumesRootDir(userDataPath, customPath);
  const isCustom = Boolean(customPath && resolve(customPath.trim()) !== resolve(defaultPath));
  return {
    currentPath,
    defaultPath,
    isCustom,
  };
}

export function copyResumesDirectory(fromDir: string, toDir: string): void {
  if (!existsSync(fromDir)) return;
  const fromNorm = normalize(resolve(fromDir));
  const toNorm = normalize(resolve(toDir));
  if (fromNorm === toNorm) return;

  mkdirSync(toNorm, { recursive: true });
  const entries = readdirSync(fromNorm, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = join(fromNorm, entry.name);
    const dstPath = join(toNorm, entry.name);
    if (entry.isDirectory()) {
      copyResumesDirectory(srcPath, dstPath);
    } else if (entry.isFile()) {
      if (!existsSync(dstPath)) {
        copyFileSync(srcPath, dstPath);
      }
    }
  }
}

export function saveResumeFile(
  userDataPath: string,
  input: SaveResumeInput,
  customPath?: string | null,
): SaveResumeResult {
  const rawFileName =
    input.fileName || (input.sourcePath ? basename(input.sourcePath) : "resume.pdf");
  const fileName = sanitizeFileName(rawFileName);
  const contentType = getResumeContentType(fileName);
  if (!contentType) {
    throw new Error("Choose a non-empty PDF, DOC, or DOCX file up to 10 MB.");
  }

  let buffer: Buffer;
  if (input.sourcePath && existsSync(input.sourcePath)) {
    const stats = statSync(input.sourcePath);
    if (stats.size === 0 || stats.size > RESUME_SIZE_LIMIT) {
      throw new Error("Choose a non-empty PDF, DOC, or DOCX file up to 10 MB.");
    }
    buffer = readFileSync(input.sourcePath);
  } else if (input.fileBuffer) {
    buffer = Buffer.isBuffer(input.fileBuffer)
      ? input.fileBuffer
      : input.fileBuffer instanceof ArrayBuffer
        ? Buffer.from(input.fileBuffer)
        : Buffer.from(input.fileBuffer);
  } else {
    throw new Error("No source file or buffer provided to saveResumeFile");
  }

  if (buffer.byteLength === 0 || buffer.byteLength > RESUME_SIZE_LIMIT) {
    throw new Error("Choose a non-empty PDF, DOC, or DOCX file up to 10 MB.");
  }

  const root = getResumesRootDir(userDataPath, customPath);
  const companyDir = sanitizeFolderName(input.companyName);
  const appFolderName = buildApplicationFolderName(input.role, input.date);
  const targetDir = join(root, companyDir, appFolderName);

  mkdirSync(targetDir, { recursive: true });
  const destPath = join(targetDir, fileName);
  writeFileSync(destPath, buffer);

  const relativePath = `${companyDir}/${appFolderName}/${fileName}`;

  return {
    success: true,
    relativePath,
    fileName,
    folderPath: targetDir,
    fullPath: destPath,
  };
}

export function resolveSafeResumePath(
  userDataPath: string,
  relativeOrFullPath: string,
  customPath?: string | null,
): string | null {
  if (!relativeOrFullPath || !relativeOrFullPath.trim()) return null;
  const root = getResumesRootDir(userDataPath, customPath);
  const full = isAbsolute(relativeOrFullPath)
    ? normalize(relativeOrFullPath)
    : resolve(root, relativeOrFullPath);

  const rootNorm = normalize(root);
  const defaultRootNorm = normalize(getDefaultResumesRootDir(userDataPath));
  const userNorm = normalize(userDataPath);

  const inside = (parent: string, child: string) => {
    const rel = relative(parent, child);
    return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
  };

  if (!inside(rootNorm, full) && !inside(defaultRootNorm, full) && !inside(userNorm, full)) {
    return null;
  }
  return full;
}

export function isManagedResumeRelativePath(
  userDataPath: string,
  candidatePath: string,
  customPath?: string | null,
): boolean {
  if (!candidatePath || isAbsolute(candidatePath)) return false;
  const root = normalize(getResumesRootDir(userDataPath, customPath));
  const full = resolve(root, candidatePath);
  const rel = relative(root, full);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return false;
  return existsSync(full);
}

export function readResumeFile(
  userDataPath: string,
  relativeOrFullPath: string,
  customPath?: string | null,
): ReadResumeResult {
  const safe = resolveSafeResumePath(userDataPath, relativeOrFullPath, customPath);
  if (!safe || !existsSync(safe)) {
    return { success: false, error: "The stored resume file is missing. Upload the resume again." };
  }
  try {
    const stats = statSync(safe);
    if (!stats.isFile() || stats.size === 0 || stats.size > RESUME_SIZE_LIMIT) {
      return { success: false, error: "The stored resume file is unreadable or invalid." };
    }
    const bytes = readFileSync(safe);
    const fileName = basename(safe);
    return {
      success: true,
      data: new Uint8Array(bytes),
      fileName,
      mimeType: getResumeContentType(fileName) || "application/octet-stream",
    };
  } catch {
    return { success: false, error: "Could not read the stored resume." };
  }
}

export function deleteManagedResumeFile(
  userDataPath: string,
  relativePath: string,
  customPath?: string | null,
): boolean {
  if (!relativePath || isAbsolute(relativePath)) return false;
  const roots = [getResumesRootDir(userDataPath, customPath), getDefaultResumesRootDir(userDataPath)];
  for (const root of roots) {
    const rootNorm = normalize(root);
    const full = resolve(rootNorm, relativePath);
    const rel = relative(rootNorm, full);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) continue;
    if (!existsSync(full)) continue;
    try {
      const stats = statSync(full);
      if (!stats.isFile()) continue;
      unlinkSync(full);
      // Clean empty parent directories up to root without touching root itself
      let parent = dirname(full);
      while (normalize(parent) !== rootNorm && parent.startsWith(rootNorm)) {
        try {
          if (readdirSync(parent).length === 0) {
            rmdirSync(parent);
            parent = dirname(parent);
          } else {
            break;
          }
        } catch {
          break;
        }
      }
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
