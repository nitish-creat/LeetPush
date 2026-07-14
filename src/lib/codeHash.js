/**
 * @fileoverview Duplicate-detection primitive. Before uploading, we hash the
 * submitted code and compare against the hash stored for that problem id.
 * If they match, we skip the network call entirely (see smart features:
 * "Duplicate detection"). Uses the browser-native Web Crypto API — no
 * external hashing library needed.
 */

/**
 * Computes the SHA-256 hash of a string, returned as a lowercase hex string.
 * @param {string} text
 * @returns {Promise<string>}
 */
export async function sha256Hex(text) {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = Array.from(new Uint8Array(digest));
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Determines whether a freshly-submitted solution is identical to the
 * last uploaded version of the same problem.
 * @param {string} newCode
 * @param {string|undefined|null} previousHash
 * @returns {Promise<{isDuplicate: boolean, hash: string}>}
 */
export async function checkDuplicate(newCode, previousHash) {
  const hash = await sha256Hex(newCode.trim());
  return { isDuplicate: Boolean(previousHash) && previousHash === hash, hash };
}
