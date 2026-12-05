import { useState, type FormEvent } from "react";
import { CountrySelect } from "./application-fields";
import { HoundMark } from "./hound-mark";
import { OnboardingPreview } from "./OnboardingPreview";
import { roleFamilies } from "../lib/onboarding";
import { COUNTRIES } from "../lib/options";

export function OnboardingView({
  onComplete,
}: {
  onComplete: (country: string, roles: string[]) => Promise<void>;
}) {
  const [country, setCountry] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(intent: "continue" | "skip") {
    setError("");
    if (!country || !COUNTRIES.includes(country)) {
      setError("Choose a country to continue.");
      return;
    }
    const chosenRoles = intent === "skip" ? [] : roles;
    setPending(true);
    try {
      await onComplete(country, chosenRoles);
    } catch {
      setError("We couldn’t save your preferences. Please try again.");
    } finally {
      setPending(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const intent = submitter?.value === "skip" ? "skip" : "continue";
    void submit(intent);
  }

  function toggleRole(value: string, checked: boolean) {
    setRoles((prev) =>
      checked ? (prev.includes(value) ? prev : [...prev, value]) : prev.filter((r) => r !== value),
    );
  }

  return (
    <main className="auth-shell onboarding-shell">
      <div className="onboarding-layout">
        <section className="onboarding-card">
          <HoundMark />
          <h1>Set up your workspace</h1>
          <p>
            We’ll put cities from your preferred country first when you add
            applications.
          </p>
          <form onSubmit={handleFormSubmit} noValidate>
            <label>
              Which country should we show cities for first?
              <CountrySelect
                value={country}
                onChange={(val) => {
                  setCountry(val);
                  if (error) setError("");
                }}
                countries={COUNTRIES}
                required
              />
            </label>
            <fieldset aria-describedby="role-family-description">
              <legend>
                What kind of work are you looking for? <span>Optional</span>
              </legend>
              <p id="role-family-description">
                Choose any that fit. Stored locally on this device to personalize your workspace.
              </p>
              <div className="onboarding-role-options">
                {roleFamilies.map(({ value, label }) => (
                  <label key={value}>
                    <input
                      type="checkbox"
                      name="roleFamilies"
                      value={value}
                      checked={roles.includes(value)}
                      onChange={(e) => toggleRole(value, e.currentTarget.checked)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            {error && (
              <p className="onboarding-error" role="alert">
                {error}
              </p>
            )}
            <div className="onboarding-actions">
              <button className="button primary" type="submit" disabled={pending}>
                {pending ? "Saving…" : "Continue to Hound"}
              </button>
              <button
                className="text-button"
                name="intent"
                value="skip"
                type="submit"
                disabled={pending}
              >
                Skip question
              </button>
            </div>
          </form>
        </section>
        <OnboardingPreview />
      </div>
    </main>
  );
}
