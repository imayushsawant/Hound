import { useId, useState } from "react";
import { ChevronDown, Plus } from "./hound-icons";
import { COUNTRIES, locationGroups, SOURCE_GROUPS } from "../lib/options";
import type { Application, Company } from "../lib/domain";

export function CountrySelect({
  value,
  defaultValue = "",
  onChange,
  name = "country",
  required = false,
  countries = COUNTRIES,
}: {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  name?: string;
  required?: boolean;
  countries?: readonly string[];
}) {
  return (
    <select
      name={name}
      value={value}
      onChange={onChange ? (e) => onChange(e.target.value) : undefined}
      defaultValue={value === undefined ? defaultValue : undefined}
      required={required}
    >
      <option value="" disabled>
        Select your country
      </option>
      {value && !countries.includes(value) && <option>{value}</option>}
      {countries.map((c) => (
        <option key={c}>{c}</option>
      ))}
    </select>
  );
}
export function LocationSelect({
  country,
  value,
  onChange,
}: {
  country: string;
  value?: string;
  onChange?: (value: string) => void;
}) {
  const { local, global } = locationGroups(country);
  const known = ["Remote", ...local, ...global];
  return (
    <select
      name="location"
      value={value}
      defaultValue={value === undefined ? "" : undefined}
      onChange={onChange ? (e) => onChange(e.target.value) : undefined}
    >
      <option value="">Select location</option>
      {value && !known.includes(value) && (
        <option value={value}>{value}</option>
      )}
      <option>Remote</option>
      {local.length > 0 && (
        <optgroup label={`Cities in ${country}`}>
          {local.map((city) => (
            <option key={city}>{city}</option>
          ))}
        </optgroup>
      )}
      <optgroup label="Global tech cities">
        {global.map((city) => (
          <option key={city}>{city}</option>
        ))}
      </optgroup>
    </select>
  );
}
export function SourceSelect({
  value,
  onChange,
}: {
  value?: string;
  onChange?: (value: string) => void;
}) {
  const known = Object.values(SOURCE_GROUPS).flat();
  return (
    <select
      name="source"
      value={value}
      defaultValue={value === undefined ? "" : undefined}
      onChange={onChange ? (e) => onChange(e.target.value) : undefined}
    >
      <option value="">Select source</option>
      {value && !known.includes(value) && <option>{value}</option>}
      {Object.entries(SOURCE_GROUPS).map(([group, sources]) => (
        <optgroup label={group} key={group}>
          {sources.map((source) => (
            <option key={source}>{source}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
export function CompanySelect({
  companies,
  applications,
  initialValue = "",
}: {
  companies: Company[];
  applications: Application[];
  initialValue?: string;
}) {
  const id = useId();
  const [value, setValue] = useState(initialValue);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const options = companies
    .filter((c) => c.name.toLowerCase().includes(value.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const exact = companies.some(
    (c) => c.name.toLowerCase() === value.trim().toLowerCase(),
  );
  const choose = (name: string) => {
    setValue(name);
    setOpen(false);
    setIndex(-1);
  };
  return (
    <div
      className="company-picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <div className="company-picker-input">
        <input
          name="company"
          aria-label="Company"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={id}
          aria-activedescendant={index >= 0 ? `${id}-${index}` : undefined}
          required
          maxLength={120}
          placeholder="Select or add a company"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setValue(e.target.value);
            setIndex(-1);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setIndex((i) => Math.min(i + 1, options.length - 1));
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(0, i - 1));
            }
            if (e.key === "Enter" && open) {
              e.preventDefault();
              if (index >= 0 && options[index]) choose(options[index].name);
              else choose(value.trim());
            }
            if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
          }}
        />
        <button
          type="button"
          aria-label="Show existing companies"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <ChevronDown size={16} />
        </button>
      </div>
      {open && (
        <div
          className="company-options"
          role="listbox"
          id={id}
          aria-label="Existing companies"
        >
          {options.map((c, i) => {
            const count = applications.filter(
              (a) => a.company === c.name,
            ).length;
            return (
              <button
                type="button"
                role="option"
                aria-selected={i === index}
                id={`${id}-${i}`}
                key={c.name}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(c.name)}
              >
                <span>{c.name}</span>
                <small>
                  {count} {count === 1 ? "application" : "applications"}
                </small>
              </button>
            );
          })}
          {!exact && value.trim() && (
            <button
              type="button"
              role="option"
              aria-selected={false}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(value.trim())}
            >
              <span>
                <Plus size={14} />
                Add “{value.trim()}”
              </span>
            </button>
          )}
          {!options.length && !value && (
            <p>Type a company name to add your first application.</p>
          )}
        </div>
      )}
    </div>
  );
}
