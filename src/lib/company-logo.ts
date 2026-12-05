import type { Company } from "./domain";

export function companyWebsite(value: string) {
  const text = value.trim();
  if (!text || /\s/.test(text)) return "";
  try {
    const url = new URL(
      /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`,
    );
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      return "";
    return url.href;
  } catch {
    return "";
  }
}

export function companyFavicon(company?: Company) {
  const website = companyWebsite(company?.domain ?? "");
  return website ? new URL("/favicon.ico", website).href : "";
}
