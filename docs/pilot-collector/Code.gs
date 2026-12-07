/**
 * The Third Eye — Blind Pilot collector (Google Apps Script web app).
 * Receives sessions forwarded by the site's /api/pilot-submit function and appends them to this sheet.
 *
 * Setup: see docs/PILOT_COLLECTION.md. In short:
 *   1. Extensions > Apps Script, paste this file.
 *   2. Project Settings > Script properties: add PILOT_SHEET_SECRET (a long random string).
 *   3. Deploy > New deployment > Web app: Execute as "Me", Who has access "Anyone".
 *   4. Put the web app URL and the same secret into Vercel as PILOT_SHEET_WEBHOOK_URL / PILOT_SHEET_SECRET.
 *
 * Tabs created automatically:
 *   Trials   — one row per decision (the analysis table; same columns as the downloadable CSV)
 *   Sessions — one row per participant, including the optional briefing text
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var expected = PropertiesService.getScriptProperties().getProperty('PILOT_SHEET_SECRET');
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!expected || body.secret !== expected) return reply_({ ok: false, error: 'unauthorized' });
    if (!body.submission_id || !body.rows || !body.columns) return reply_({ ok: false, error: 'bad payload' });

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sessions = sheet_(ss, 'Sessions', [
      'submission_id', 'received_at_utc', 'participant_id', 'role', 'years_exp', 'order_group', 'assignment_method',
      'consent_given', 'n_trials', 'benchmark_sha256', 'briefing_case_id', 'briefing_condition',
      'allow_anonymous_quote', 'briefing_text', 'briefing_evidence',
    ]);

    // Retries from the browser reuse the same submission_id: store each session once.
    var ids = sessions.getLastRow() > 1 ? sessions.getRange(2, 1, sessions.getLastRow() - 1, 1).getValues() : [];
    for (var i = 0; i < ids.length; i++) {
      if (ids[i][0] === body.submission_id) return reply_({ ok: true, duplicate: true });
    }

    var trials = sheet_(ss, 'Trials', body.columns);
    if (body.rows.length) {
      // Write as plain text first so nothing is ever evaluated as a formula, then let numbers stay numbers.
      trials.getRange(trials.getLastRow() + 1, 1, body.rows.length, body.columns.length).setValues(body.rows.map(safeRow_));
    }
    var s = body.session || {};
    var b = body.briefing || {};
    sessions.appendRow(safeRow_([
      body.submission_id, body.received_at_utc, s.participant_id, s.role, s.years_exp, s.order_group, s.assignment_method,
      s.consent_given, s.n_trials, s.benchmark_sha256, b.case_id || '', b.condition || '',
      b.allow_anonymous_quote === true, b.text || '', b.evidence || '',
    ]));
    return reply_({ ok: true });
  } catch (err) {
    return reply_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function sheet_(ss, name, header) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.appendRow(header);
    sh.setFrozenRows(1);
  }
  return sh;
}

function safeRow_(row) {
  return row.map(function (v) {
    if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
    return v === null || v === undefined ? '' : v;
  });
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
