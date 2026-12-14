#!/usr/bin/env node
// Generate APP_PASSCODE_HASH (scrypt, format scrypt:<saltHex>:<hashHex>).
// Usage: node scripts/hash-passcode.mjs 'your-passcode'
// Run this yourself; never commit the passcode or its hash output to a
// shared log. Paste only the printed hash into .env.local / Vercel env.
import { randomBytes, scryptSync } from "node:crypto";

const passcode = process.argv[2];
if (!passcode) {
  console.error("Usage: node scripts/hash-passcode.mjs 'your-passcode'");
  process.exit(1);
}
const salt = randomBytes(16).toString("hex");
const derived = scryptSync(passcode, salt, 64).toString("hex");
console.log(`scrypt:${salt}:${derived}`);
