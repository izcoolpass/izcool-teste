// Prints fresh secrets for a .env file. Run: node scripts/gen-keys.mjs
// `--vapid` prints only the Web Push keys: use it on an environment that already has the others (changing
// PII or cookie keys makes stored data unreadable and signs everyone out).
// Never commit the output. Each environment (local, test, production) gets its own values.
import { randomBytes } from "node:crypto";
import { generateVAPIDKeys } from "web-push";

const kid = `k${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`;
const key = () => randomBytes(32).toString("base64");
const token = (n) => randomBytes(n).toString("base64url");
const onlyVapid = process.argv.includes("--vapid");

if (!onlyVapid) {
  console.log(`COOKIE_KEYS='${JSON.stringify({ [kid]: key() })}'`);
  console.log(`COOKIE_ACTIVE_KID=${kid}`);
  console.log(`PII_KEYS='${JSON.stringify({ [kid]: key() })}'`);
  console.log(`PII_ACTIVE_KID=${kid}`);
  console.log(`PII_HMAC_KEY=${key()}`);
  console.log(`CRON_SECRET=${token(32)}`);
  console.log(`MAINTENANCE_BYPASS_TOKEN=${token(24)}`);
}

// D150: Web Push (optional). The public key reaches the page through a server prop, so there is no NEXT_PUBLIC variable.
const vapid = generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${vapid.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${vapid.privateKey}`);
console.log("VAPID_SUBJECT=mailto:contato@izcool.com.br");
