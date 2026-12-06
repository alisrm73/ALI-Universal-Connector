import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual
} from "node:crypto";
import { promisify } from "node:util";
import { isIP } from "node:net";

const scrypt = promisify(scryptCallback);
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 32;
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const MAX_SESSIONS = 1000;
const MAX_TRACKED_ADDRESSES = 10000;
const LOGIN_COOLDOWN_SECONDS = 60;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const PASSWORD_PATTERN = /^[A-Za-z0-9]{8}$/;

function parsePasswordHash(value) {
  if (typeof value !== "string") throw new TypeError("MCP_LOGIN_PASSWORD_HASH is required.");
  const parts = value.split("$");
  if (parts.length !== 7 || parts[1] !== "scrypt" ||
      parts[2] !== String(SCRYPT_N) || parts[3] !== String(SCRYPT_R) ||
      parts[4] !== String(SCRYPT_P)) {
    throw new TypeError("MCP_LOGIN_PASSWORD_HASH has an unsupported format.");
  }
  let salt;
  let key;
  try {
    salt = Buffer.from(parts[5], "base64url");
    key = Buffer.from(parts[6], "base64url");
  } catch {
    throw new TypeError("MCP_LOGIN_PASSWORD_HASH is invalid.");
  }
  if (salt.length !== 16 || key.length !== KEY_LENGTH ||
      salt.toString("base64url") !== parts[5] ||
      key.toString("base64url") !== parts[6]) {
    throw new TypeError("MCP_LOGIN_PASSWORD_HASH is invalid.");
  }
  return { salt, key };
}

function tokenDigest(token) {
  return createHash("sha256").update(token, "utf8").digest();
}

function loginAddress(request) {
  const distinct = request?.headersDistinct?.["cf-connecting-ip"];
  const edgeAddress = Array.isArray(distinct)
    ? distinct.length === 1 ? distinct[0] : null
    : request?.headers?.["cf-connecting-ip"];
  if (typeof edgeAddress === "string" && isIP(edgeAddress) !== 0) {
    return `edge:${edgeAddress}`;
  }
  const socketAddress = request?.socket?.remoteAddress;
  return typeof socketAddress === "string" && socketAddress
    ? `socket:${socketAddress}`
    : "unknown";
}

/**
 * One-account password login. Password hashes are provisioned out of band;
 * only short-lived token digests are retained in memory.
 */
export function createSingleUserPasswordAuth({
  email,
  passwordHash,
  principalId,
  sessionTtlSeconds = SESSION_TTL_SECONDS,
  now = () => Date.now()
} = {}) {
  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email !== email.trim() || email !== email.toLowerCase()) {
    throw new TypeError("MCP_LOGIN_EMAIL must be a lowercase email address.");
  }
  if (typeof principalId !== "string" || !principalId.trim() || principalId !== principalId.trim()) {
    throw new TypeError("A valid principal id is required.");
  }
  if (!Number.isSafeInteger(sessionTtlSeconds) || sessionTtlSeconds < 300 ||
      sessionTtlSeconds > 24 * 60 * 60) {
    throw new TypeError("Session lifetime must be between 5 minutes and 24 hours.");
  }
  const expected = parsePasswordHash(passwordHash);
  const sessions = new Map();
  const attempts = new Map();

  function prune(currentSeconds) {
    for (const [digest, session] of sessions) {
      if (session.expiresAt <= currentSeconds) sessions.delete(digest);
    }
    for (const [key, state] of attempts) {
      if (state.resetAt <= currentSeconds && state.blockedUntil <= currentSeconds) attempts.delete(key);
    }
  }

  async function login(request, credentials) {
    const currentSeconds = Math.floor(now() / 1000);
    prune(currentSeconds);
    const address = loginAddress(request);
    const state = attempts.get(address) ?? {
      failures: 0,
      resetAt: currentSeconds + LOGIN_COOLDOWN_SECONDS,
      blockedUntil: 0
    };
    if (state.blockedUntil > currentSeconds) {
      return { statusCode: 429, retryAfter: state.blockedUntil - currentSeconds };
    }

    const suppliedEmail = credentials?.email;
    const suppliedPassword = credentials?.password;
    let validPassword = false;
    if (typeof suppliedPassword === "string" && PASSWORD_PATTERN.test(suppliedPassword)) {
      const actual = await scrypt(suppliedPassword, expected.salt, KEY_LENGTH, {
        N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024
      });
      validPassword = timingSafeEqual(actual, expected.key);
    } else {
      // Keep invalid-format attempts on a comparable expensive path.
      await scrypt("00000000", expected.salt, KEY_LENGTH, {
        N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024
      });
    }

    if (suppliedEmail !== email || !validPassword) {
      state.failures += 1;
      if (state.failures >= 5) {
        state.blockedUntil = currentSeconds + LOGIN_COOLDOWN_SECONDS;
        state.failures = 0;
      }
      if (!attempts.has(address) && attempts.size >= MAX_TRACKED_ADDRESSES) {
        attempts.delete(attempts.keys().next().value);
      }
      attempts.set(address, state);
      return { statusCode: 401 };
    }

    attempts.delete(address);
    if (sessions.size >= MAX_SESSIONS) {
      return { statusCode: 503 };
    }
    const token = randomBytes(32).toString("base64url");
    const expiresAt = currentSeconds + sessionTtlSeconds;
    sessions.set(tokenDigest(token).toString("hex"), {
      digest: tokenDigest(token),
      expiresAt
    });
    return { statusCode: 200, token, tokenType: "Bearer", expiresAt };
  }

  async function authenticateRequest(request) {
    const distinct = request?.headersDistinct?.authorization;
    if (Array.isArray(distinct) && distinct.length !== 1) return null;
    const authorization = Array.isArray(distinct)
      ? distinct[0]
      : request?.headers?.authorization;
    if (typeof authorization !== "string") return null;
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization);
    if (!match || !TOKEN_PATTERN.test(match[1])) return null;
    const currentSeconds = Math.floor(now() / 1000);
    prune(currentSeconds);
    const candidate = tokenDigest(match[1]);
    let valid = false;
    let identity = null;
    for (const session of sessions.values()) {
      const equal = timingSafeEqual(candidate, session.digest);
      if (equal && session.expiresAt > currentSeconds) {
        valid = true;
        identity = { principalId };
      }
    }
    return valid ? identity : null;
  }

  return Object.freeze({ login, authenticateRequest });
}

/** Create a password hash for MCP_LOGIN_PASSWORD_HASH using Node.js built-ins. */
export async function createPasswordHash(password, { salt = randomBytes(16) } = {}) {
  if (typeof password !== "string" || !PASSWORD_PATTERN.test(password)) {
    throw new TypeError("Password must contain exactly 8 English letters or digits.");
  }
  if (!Buffer.isBuffer(salt) || salt.length !== 16) {
    throw new TypeError("Password salt must be 16 random bytes.");
  }
  const key = await scrypt(password, salt, KEY_LENGTH, {
    N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024
  });
  return `$scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}
