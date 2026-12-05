import type { Store } from "./domain";

export function removeFixtures(store: Store): Store {
  if (!store.demo) return store;
  const applications = store.applications.filter(
    (a) => !/^demo-\d+$/.test(a.id),
  );
  const sampleNames = new Set([
    "Linear",
    "Vercel",
    "Notion",
    "Figma",
    "Stripe",
    "Raycast",
    "Framer",
    "Spotify",
  ]);
  return {
    ...store,
    demo: false,
    applications,
    companies: store.companies.filter(
      (c) =>
        !sampleNames.has(c.name) ||
        applications.some((a) => a.company === c.name),
    ),
    boards: store.boards.filter((b) => !["board-1", "board-2"].includes(b.id)),
  };
}
