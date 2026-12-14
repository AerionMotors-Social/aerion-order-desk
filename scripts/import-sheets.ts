import { ImportInProgress, runSheetsImport } from "../lib/import/run";
import {
  importConfiguration,
  SheetsAuthenticationError,
} from "../lib/import/sheets";

async function main() {
  try {
    importConfiguration();
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Invalid import configuration",
    );
    process.exitCode = 1;
    return;
  }

  try {
    console.log(JSON.stringify(await runSheetsImport()));
  } catch (error) {
    console.error(
      error instanceof ImportInProgress
        ? "Import already running"
        : error instanceof SheetsAuthenticationError
          ? error.message
          : "Google Sheets import failed. Check Sheets access and database connectivity.",
    );
    process.exitCode = 1;
  }
}

void main();
