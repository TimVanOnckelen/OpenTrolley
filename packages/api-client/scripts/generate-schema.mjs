import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import openapiTS, { astToString, COMMENT_HEADER } from "openapi-typescript";

const contractUrl = new URL("../openapi/openapi.yaml", import.meta.url);
const schemaPath = fileURLToPath(
  new URL("../src/generated/schema.ts", import.meta.url),
);
const schemaName = "src/generated/schema.ts";
const contractName = "openapi/openapi.yaml";

async function generateSchema() {
  const ast = await openapiTS(contractUrl);
  return `${COMMENT_HEADER}${astToString(ast)}`;
}

async function writeSchema() {
  await writeFile(schemaPath, await generateSchema(), "utf8");
  console.log(`Wrote ${schemaName} from ${contractName}.`);
  return 0;
}

async function checkSchema() {
  const tempDir = await mkdtemp(join(tmpdir(), "opentrolley-schema-"));
  try {
    const tempPath = join(tempDir, "schema.ts");
    await writeFile(tempPath, await generateSchema(), "utf8");
    const expected = await readFile(tempPath);

    let actual;
    try {
      actual = await readFile(schemaPath);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      console.error(
        `${schemaName} is missing. Run "npm run generate" and commit the result.`,
      );
      return 1;
    }

    if (!actual.equals(expected)) {
      console.error(
        `${schemaName} is stale: it does not match ${contractName}. Run "npm run generate" and commit the result.`,
      );
      return 1;
    }

    console.log(`${schemaName} is up to date with ${contractName}.`);
    return 0;
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

process.exitCode = process.argv.includes("--check")
  ? await checkSchema()
  : await writeSchema();
