// Copy to config.js with Supabase project URL + anon (publishable) key only. Never service key.
window.NEURAL_CONFIG={
  SUPABASE_URL:'https://YOUR_PROJECT.supabase.co',
  SUPABASE_ANON_KEY:'YOUR_ANON_KEY',
  // Optional, prepared in code (phase 2). Leave empty until set up:
  // TURNSTILE_SITE_KEY:'',   // Cloudflare Turnstile site key + enable CAPTCHA in Supabase Auth
  // ERROR_REPORT_URL:'',     // free error-tracking ingest endpoint (no tokens/PII are sent)
};
