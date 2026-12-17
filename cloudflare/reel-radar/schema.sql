-- One compact frame per observed UTC minute. Missing counts remain absent.
CREATE TABLE IF NOT EXISTS frames (
  minute INTEGER PRIMARY KEY,
  sampled INTEGER NOT NULL,
  counters TEXT NOT NULL CHECK(json_valid(counters)),
  missing INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reels (
  id TEXT PRIMARY KEY,
  account TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  published INTEGER NOT NULL,
  title TEXT NOT NULL
);
-- A rolling Superwall report per six-hour period, updated every 15 minutes.
CREATE TABLE IF NOT EXISTS reports (
  slot INTEGER PRIMARY KEY,
  start INTEGER NOT NULL,
  end INTEGER NOT NULL,
  counts TEXT NOT NULL CHECK(json_valid(counts))
);
CREATE TABLE IF NOT EXISTS health (
  source TEXT PRIMARY KEY,
  attempted INTEGER NOT NULL,
  status TEXT NOT NULL
);
