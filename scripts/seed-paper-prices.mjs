#!/usr/bin/env node
/**
 * Seed the Firestore `paperPrices` collection.
 *
 * These are SAMPLE prices for local development. They are NOT used at runtime
 * unless present in Firestore, and they should be reviewed by the operator
 * before going live. Re-running is safe: documents use deterministic ids and are
 * overwritten with the values below.
 *
 * Usage:
 *   node --env-file=.env.local scripts/seed-paper-prices.mjs
 */
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const CLIENT_EMAIL = process.env.FIREBASE_CLIENT_EMAIL;
const PRIVATE_KEY = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

if (!PROJECT_ID) {
  console.error("Missing FIREBASE_PROJECT_ID or NEXT_PUBLIC_FIREBASE_PROJECT_ID.");
  process.exit(1);
}

if (!getApps().length) {
  initializeApp(
    CLIENT_EMAIL && PRIVATE_KEY
      ? { credential: cert({ projectId: PROJECT_ID, clientEmail: CLIENT_EMAIL, privateKey: PRIVATE_KEY }), projectId: PROJECT_ID }
      : { projectId: PROJECT_ID }
  );
}

const db = getFirestore();

/** SAMPLE data — adjust pricePerSheet to your real per-sheet costs. */
const samples = [
  { paperSize: "A4", pricePerSheet: 1.5, gsm: 75 },
  { paperSize: "A3", pricePerSheet: 3, gsm: 75 },
  { paperSize: "A5", pricePerSheet: 1, gsm: 75 },
  { paperSize: "Letter", pricePerSheet: 1.6, gsm: 75 },
  { paperSize: "Legal", pricePerSheet: 1.8, gsm: 75 },
];

const effectiveFrom = new Date().toISOString();
const batch = db.batch();

for (const sample of samples) {
  const id = `${sample.paperSize.toLowerCase()}-standard`;
  batch.set(
    db.collection("paperPrices").doc(id),
    {
      paperSize: sample.paperSize,
      paperType: "standard",
      gsm: sample.gsm,
      pricePerSheet: sample.pricePerSheet,
      currency: "INR",
      isActive: true,
      version: "v1",
      effectiveFrom,
      sample: true,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

await batch.commit();
console.log(
  `Seeded ${samples.length} sample paper prices into project ${PROJECT_ID}. ` +
    "Review values before enabling paper-based pricing in production."
);
