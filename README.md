# Hangr Lab

Dry clean fabric testing and care reports, by Hangr. Brands send fabric lists, the lab logs swatches with QR labels,
measures shrinkage, checks colour from a side-by-side photo (grey-card corrected, CIEDE2000 to an indicative grey-scale
grade, plus an optional AI second opinion), and issues locked, approved reports in the client's own template.

Static site on GitHub Pages, no build step. Sign-in and data are on the Hangr Supabase project, behind row level security;
the publishable key in `app.js` grants nothing on its own.
