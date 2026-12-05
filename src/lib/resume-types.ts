export const resumeSizeLimit = 10 * 1024 * 1024;
export function resumeContentType(name: string) {
  const extension = name.match(/\.([a-z]+)$/i)?.[1].toLowerCase();
  if (extension === "pdf") return "application/pdf";
  if (extension === "doc") return "application/msword";
  if (extension === "docx") {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  return null;
}
