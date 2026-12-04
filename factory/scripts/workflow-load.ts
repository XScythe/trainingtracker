// Loads a workflow file the way T3 does, with a stub `T3` global, and lists what it registers.
// Runs no workflow body. Used by the load test and by deploy.ts.
export type Registered = { name: string; version: number; triggers: number };

export async function loadWorkflowFile(file: string): Promise<Registered[]> {
  const registered: Registered[] = [];
  const any: unknown = new Proxy(function () {}, {
    get: (_target, key) => (key === Symbol.toPrimitive ? () => "stub" : any),
    apply: () => any,
  });
  const globals = globalThis as Record<string, unknown>;
  const saved = ["T3", "Effect", "Schema", "Option", "Duration", "Schedule"].map((name) => [name, globals[name]] as const);
  globals.T3 = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === "workflow"
          ? (name: string, options: { version: number; triggers?: unknown[] }) => {
              registered.push({ name, version: options.version, triggers: options.triggers?.length ?? 0 });
              return { name, version: options.version };
            }
          : any,
    },
  );
  for (const name of ["Effect", "Schema", "Option", "Duration", "Schedule"]) globals[name] = any;
  try {
    await import(`${file}?load=${Date.now()}`);
  } finally {
    for (const [name, value] of saved) globals[name] = value;
  }
  return registered;
}

/** Problems T3 would only show at runtime: duplicate versions, or triggers on a version that is not the newest. */
export function registrationProblems(registered: Registered[]): string[] {
  const problems: string[] = [];
  const byName = new Map<string, Registered[]>();
  for (const entry of registered) byName.set(entry.name, [...(byName.get(entry.name) ?? []), entry]);
  for (const [name, versions] of byName) {
    const numbers = versions.map((v) => v.version);
    if (new Set(numbers).size !== numbers.length) problems.push(`${name} registers a version twice: ${numbers.join(", ")}`);
    const newest = Math.max(...numbers);
    for (const v of versions) {
      if (v.triggers > 0 && v.version !== newest)
        problems.push(`${name}@${v.version} has triggers but ${name}@${newest} is newer; only the newest version should start runs`);
    }
    if (versions.some((v) => v.triggers > 0) && !versions.some((v) => v.version === newest && v.triggers > 0)) {
      problems.push(`${name}@${newest} is the newest version but has no triggers, while an older one does`);
    }
  }
  return problems;
}
