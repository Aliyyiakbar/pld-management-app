// server/models/db.js
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

let supabase;

if (process.env.PLD_DEMO_MODE === '1') {
    // Demo / offline development mode: serve the entire API from an
    // in-memory store so the app boots without Supabase credentials.
    // Opt-in only: without PLD_DEMO_MODE=1 missing creds remain a hard failure,
    // so a misconfigured deploy can never silently run on volatile memory.
    const { createInMemorySupabase } = require('../utils/inMemorySupabase');
    const { demoSeed } = require('../utils/demoSeed');
    supabase = createInMemorySupabase(demoSeed());
    console.log('[DEMO MODE] Using in-memory database — data resets on restart. Set SUPABASE_URL/SUPABASE_KEY for persistence.');
} else if (!process.env.SUPABASE_URL || !process.env.SUPABASE_KEY) {
    console.error("Missing SUPABASE_URL or SUPABASE_KEY in environment variables.");
    process.exit(1);
} else {
    supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
    console.log(`Database connected to Supabase URL: ${process.env.SUPABASE_URL}`);
}

// Mock lowdb so that things don't break immediately while we refactor.
// This is intentionally left blank since all models should use supabase directly.
const db = {};

module.exports = { supabase, db };
