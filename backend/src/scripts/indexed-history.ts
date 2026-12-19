import { sql } from "../db";
import { convertLegacyHistory, restoreHistoryDay, sealHistoryDay, verifyIndexedHistory } from "../services/indexed-history";
import { sources } from "../services/history-file";

const [action, input, ...extra] = process.argv.slice(2);
try {
  if (extra.length) throw new Error("Specify a single history day or archive");
  if (action === "verify" && !input) {
    console.log("Verified indexed history", await verifyIndexedHistory());
  } else if (action === "convert" && input) {
    console.log("Converted observations", await convertLegacyHistory(input));
  } else if ((action === "seal" || action === "restore") && input && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    if (action === "restore") {
      console.log("Restored records", await restoreHistoryDay(input));
    } else {
      for (const source of sources) console.log(source, await sealHistoryDay(source, input));
    }
  } else {
    throw new Error("Usage: indexed-history verify | convert <archive.ndjson.gz> | seal <UTC-day> | restore <UTC-day>");
  }
} finally {
  await sql.end();
}
