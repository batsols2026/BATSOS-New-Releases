// Who is logged in, as far as the main process is concerned. The renderer can no
// longer claim an identity: auth:login sets it, auth:logout clears it, and the IPC
// guard (ipc-guard.js) reads it on every call.
let currentUserId = null;

function setSessionUser(userId) {
  currentUserId = userId || null;
}

function clearSession() {
  currentUserId = null;
}

function getSessionUserId() {
  return currentUserId;
}

// Wrong admin/manager PINs entered in authorisation prompts (void, restore, reset).
// Shared across those prompts so a 4-digit PIN cannot be guessed by retrying.
const PIN_MAX_FAILURES = 5;
const PIN_WINDOW_MS = 5 * 60 * 1000;
let pinFailures = [];

function pinLockMessage() {
  const now = Date.now();
  pinFailures = pinFailures.filter(t => now - t < PIN_WINDOW_MS);
  if (pinFailures.length < PIN_MAX_FAILURES) return null;
  const minutes = Math.max(1, Math.ceil((PIN_WINDOW_MS - (now - pinFailures[0])) / 60000));
  return `Too many wrong PINs. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
}

function recordPinResult(ok) {
  if (ok) pinFailures = [];
  else pinFailures.push(Date.now());
}

module.exports = { setSessionUser, clearSession, getSessionUserId, pinLockMessage, recordPinResult };
