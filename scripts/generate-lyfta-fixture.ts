// Writes the synthetic Lyfta export the tests and the Maestro flow import: bun scripts/generate-lyfta-fixture.ts
import fs from "node:fs";
import path from "node:path";
import { lyftaWorkbook, SYNTHETIC_LYFTA_ROWS } from "../src/domain/fixtures/synthetic-lyfta";

const file = path.join(__dirname, "..", "tests", "fixtures", "synthetic-lyfta-export.xlsx");
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, lyftaWorkbook(SYNTHETIC_LYFTA_ROWS));
console.log(`wrote ${path.relative(process.cwd(), file)}`);
