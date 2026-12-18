/** @OnlyCurrentDoc */
const AERION_PHOTO_TRIGGER = "syncAerionColumnD";
const AERION_IMAGE_BATCH = 6;
const AERION_IMAGE_LIMIT = 3 * 1024 * 1024;

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Aerion Image Sync")
    .addItem("Configure and start", "configureAerionImageSync")
    .addToUi();
}

function configureAerionImageSync() {
  const ui = SpreadsheetApp.getUi();
  const settings = PropertiesService.getScriptProperties();
  if (!settings.getProperty("AERION_SUPABASE_URL") ||
      !settings.getProperty("AERION_SUPABASE_PUBLISHABLE_KEY")) {
    throw new Error("Add the Supabase URL and publishable key in Apps Script project settings first.");
  }
  const reply = ui.prompt("Aerion Image Sync", "Paste the dedicated image-sync key.", ui.ButtonSet.OK_CANCEL);
  if (reply.getSelectedButton() !== ui.Button.OK) return;
  const key = reply.getResponseText().trim();
  if (!/^[a-f0-9]{64}$/.test(key)) {
    ui.alert("Enter the 64-character image-sync key.");
    return;
  }
  PropertiesService.getUserProperties().setProperty("AERION_IMAGE_SYNC_KEY", key);
  installAerionImageSync();
  ui.alert("Column D pictures will sync every 15 minutes.");
}

function installAerionImageSync() {
  // Confirm access and a working connection before creating the scheduled job.
  syncAerionColumnD();
  const existing = ScriptApp.getProjectTriggers().filter(
    (trigger) => trigger.getHandlerFunction() === AERION_PHOTO_TRIGGER,
  );
  if (existing.length === 0) {
    ScriptApp.newTrigger(AERION_PHOTO_TRIGGER).timeBased().everyMinutes(15).create();
  }
  console.log("Aerion image sync is scheduled every 15 minutes.");
}

function syncAerionColumnD() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const settings = PropertiesService.getScriptProperties();
    const baseUrl = settings.getProperty("AERION_SUPABASE_URL");
    const publishableKey = settings.getProperty("AERION_SUPABASE_PUBLISHABLE_KEY");
    const syncKey = PropertiesService.getUserProperties().getProperty("AERION_IMAGE_SYNC_KEY");
    if (
      !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(baseUrl || "") ||
      !publishableKey || !/^[a-f0-9]{64}$/.test(syncKey || "")
    ) {
      throw new Error("Set up the three Aerion image-sync settings before running this script.");
    }

    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Custom Order");
    if (!sheet) throw new Error("Custom Order tab unavailable.");
    const head = sheet.getRange("B2:D2").getDisplayValues()[0];
    if (head.join("|") !== "PO No|Customer Name|Image Visualization") {
      throw new Error("The Custom Order columns have changed.");
    }
    const rowCount = sheet.getLastRow() - 2;
    const rows = rowCount > 0 ? sheet.getRange(3, 2, rowCount, 3).getValues() : [];
    const photos = rows.flatMap(([po, customer, image]) => {
      const sourceCustomer = normalizeAerionCustomer(customer);
      const number = Number(po);
      if (
        !Number.isSafeInteger(number) || number <= 0 || number > 2147483647 ||
        !sourceCustomer || !image || typeof image.getContentUrl !== "function"
      ) return [];
      return [{ po: number, customer: sourceCustomer, image }];
    });

    if (!photos.length) {
      throw new Error("No in-cell images could be read from column D.");
    }

    const poCounts = new Map();
    for (const photo of photos) poCounts.set(photo.po, (poCounts.get(photo.po) || 0) + 1);
    const uniquePhotos = photos.filter((photo) => poCounts.get(photo.po) === 1);
    const stats = { uploaded: 0, unchanged: 0, skipped: photos.length - uniquePhotos.length, failed: 0 };
    const rpc = (photo, image, specId) => ({
      url: baseUrl + "/rest/v1/rpc/sync_cmf_sheet_render",
      method: "post",
      contentType: "application/json",
      headers: { apikey: publishableKey },
      payload: JSON.stringify({
        sync_key: syncKey, source_po: photo.po, source_customer: photo.customer,
        ...(image ? { image_base64: image, expected_spec: specId } : {}),
      }),
      followRedirects: false,
      muteHttpExceptions: true,
    });

    for (let i = 0; i < uniquePhotos.length; i += AERION_IMAGE_BATCH) {
      const batch = uniquePhotos.slice(i, i + AERION_IMAGE_BATCH);
      const metadata = UrlFetchApp.fetchAll(batch.map((photo) => rpc(photo)));
      const work = [];
      for (let j = 0; j < batch.length; j++) {
        const state = aerionImageReply(metadata[j]);
        if (!state) { stats.failed++; continue; }
        if (state.status !== "ready") { stats.skipped++; continue; }
        try {
          const url = batch[j].image.getContentUrl();
          if (!/^https:\/\/(?:docs\.google\.com|[a-z0-9-]+\.googleusercontent\.com)\//i.test(url || "")) {
            stats.failed++;
            continue;
          }
          work.push({ photo: batch[j], state, url });
        } catch {
          stats.failed++;
        }
      }
      const assets = work.length
        ? UrlFetchApp.fetchAll(work.map(({ url }) => ({
            url, followRedirects: false, muteHttpExceptions: true,
          })))
        : [];
      const uploads = [];
      for (let j = 0; j < assets.length; j++) {
        if (assets[j].getResponseCode() !== 200) { stats.failed++; continue; }
        const bytes = assets[j].getContent();
        if (!bytes.length || bytes.length > AERION_IMAGE_LIMIT) { stats.failed++; continue; }
        const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)
          .map((byte) => (byte & 255).toString(16).padStart(2, "0")).join("");
        if (digest === work[j].state.digest) { stats.unchanged++; continue; }
        uploads.push(rpc(work[j].photo, Utilities.base64Encode(bytes), work[j].state.specId));
      }
      for (const response of uploads.length ? UrlFetchApp.fetchAll(uploads) : []) {
        if (aerionImageReply(response)?.status === "ready") stats.uploaded++;
        else stats.failed++;
      }
    }

    console.log(JSON.stringify(stats));
    if (stats.failed) throw new Error("Some column D pictures could not sync. See the counts in the execution log.");
    if (!stats.uploaded && !stats.unchanged) throw new Error("No column D pictures could be matched to an editable imported spec.");
  } finally {
    lock.releaseLock();
  }
}

function aerionImageReply(response) {
  if (response.getResponseCode() === 401) throw new Error("The image-sync key was rejected.");
  if (response.getResponseCode() !== 200) return null;
  try { return JSON.parse(response.getContentText()); } catch { return null; }
}

function normalizeAerionCustomer(value) {
  return String(value ?? "").trim().normalize("NFKC")
    .replace(/[“”‘’]/g, (mark) => mark === "“" || mark === "”" ? '"' : "'")
    .replace(/\s+/g, " ").toLowerCase();
}
