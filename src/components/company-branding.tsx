import type { Company } from "../lib/domain";
import { companyWebsite } from "../lib/company-logo";

export function CompanyBranding({
  company,
  onSave,
}: {
  company: Company;
  onSave: (patch: Pick<Company, "domain">) => void;
}) {
  return (
    <form
      key={`${company.name}-${company.domain}`}
      className="company-branding"
      onSubmit={(event) => {
        event.preventDefault();
        for (const field of event.currentTarget.querySelectorAll("input")) {
          field.setCustomValidity(
            field.value.trim() && !companyWebsite(field.value)
              ? "Enter a valid HTTP or HTTPS URL."
              : "",
          );
          if (!field.reportValidity()) return;
        }
        const data = new FormData(event.currentTarget);
        onSave({
          domain: companyWebsite(String(data.get("companyWebsite") || "")),
        });
      }}
    >
      <label>
        Company website
        <input
          name="companyWebsite"
          defaultValue={company.domain}
          placeholder="company.com"
          maxLength={2048}
          onChange={(event) => event.currentTarget.setCustomValidity("")}
          onBlur={(event) =>
            event.currentTarget.setCustomValidity(
              event.currentTarget.value.trim() &&
                !companyWebsite(event.currentTarget.value)
                ? "Enter a valid HTTP or HTTPS website."
                : "",
            )
          }
        />
      </label>
      <button type="submit" className="button small">
        Save website
      </button>
    </form>
  );
}
