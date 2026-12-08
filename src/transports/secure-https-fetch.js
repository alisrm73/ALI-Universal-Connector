import { lookup as dnsLookup } from "node:dns/promises";
import { isIP, BlockList } from "node:net";
import { request as httpsRequest } from "node:https";
import { Readable } from "node:stream";

const blockedIpv4 = new BlockList();
for (const [subnet, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4]
]) blockedIpv4.addSubnet(subnet, prefix, "ipv4");

const globalIpv6 = new BlockList();
globalIpv6.addSubnet("2000::", 3, "ipv6");

const blockedIpv6 = new BlockList();
for (const [subnet, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20]
]) blockedIpv6.addSubnet(subnet, prefix, "ipv6");

/** Returns true only for globally routable unicast addresses. */
export function isPublicIpAddress(address) {
  const family = isIP(address);
  if (family === 4) return !blockedIpv4.check(address, "ipv4");
  if (family === 6) {
    return globalIpv6.check(address, "ipv6") &&
      !blockedIpv6.check(address, "ipv6");
  }
  return false;
}

async function resolvePublicAddresses(hostname, lookupImpl) {
  const records = await lookupImpl(hostname, { all: true, verbatim: true });
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error("DNS lookup returned no addresses.");
  }

  for (const record of records) {
    if (!record || typeof record.address !== "string" ||
        !isPublicIpAddress(record.address) ||
        record.family !== isIP(record.address)) {
      throw new Error("DNS lookup returned a non-public or invalid address.");
    }
  }
  return records;
}

/**
 * Fetch-compatible HTTPS client that validates every DNS answer and pins the
 * socket lookup to one validated address. TLS certificate and SNI checks keep
 * using the original hostname, preventing DNS rebinding between validation
 * and connection.
 */
export async function createPinnedHttpsResponse(url, options = {}, {
  lookupImpl = dnsLookup,
  requestImpl = httpsRequest
} = {}) {
  const target = url instanceof URL ? url : new URL(url);
  if (target.protocol !== "https:" || !target.hostname) {
    throw new TypeError("Pinned HTTPS requests require an HTTPS hostname.");
  }

  const records = await resolvePublicAddresses(target.hostname, lookupImpl);
  const selected = records[0];

  return new Promise((resolve, reject) => {
    let settled = false;
    const finishReject = error => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    let request;
    try {
      const outgoingHeaders = Object.fromEntries(
        new Headers(options.headers).entries()
      );
      request = requestImpl(target, {
        method: options.method,
        headers: outgoingHeaders,
        signal: options.signal,
        servername: target.hostname,
        rejectUnauthorized: true,
        lookup(hostname, lookupOptions, callback) {
          if (hostname !== target.hostname) {
            callback(new Error("Unexpected hostname during pinned DNS lookup."));
            return;
          }
          if (lookupOptions?.all) {
            callback(null, [{ address: selected.address, family: selected.family }]);
          } else {
            callback(null, selected.address, selected.family);
          }
        }
      });
    } catch (error) {
      finishReject(error);
      return;
    }

    request.once("error", finishReject);
    request.once("response", incoming => {
      if (settled) {
        incoming.destroy();
        return;
      }
      settled = true;
      const headers = new Headers();
      for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
        headers.append(incoming.rawHeaders[index], incoming.rawHeaders[index + 1]);
      }
      const status = incoming.statusCode ?? 502;
      const noBody = status === 204 || status === 205 || status === 304 ||
        options.method === "HEAD";
      const body = noBody ? null : Readable.toWeb(incoming);
      if (noBody) incoming.resume();
      resolve(new Response(body, {
        status,
        statusText: incoming.statusMessage,
        headers
      }));
    });

    if (options.body !== undefined) request.end(options.body);
    else request.end();
  });
}
