-- What each posting says, as the filters in Jobs need it (kitty.core.job_facts reads it from the posting's
-- own words; server/src/jobs/facts.rs filters and counts by it). Empty: the posting does not say.
-- A list is its values between bars, "|Python|C++|", so one value is found with instr().
CREATE TABLE job_facts (
    job_id    INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
    read_from TEXT NOT NULL,             -- the posting and the rules it was read by
    pay       TEXT NOT NULL,             -- "$70,000 to $85,000 a year"
    pay_low   REAL,                      -- dollars an hour
    pay_high  REAL,
    deadline  TEXT,                      -- YYYY-MM-DD, from the text
    seasons   TEXT NOT NULL,             -- "|Summer 2027|"
    place     TEXT NOT NULL,             -- remote, hybrid or onsite
    states    TEXT NOT NULL,             -- "|TX|CA|"
    years     TEXT NOT NULL,             -- the class years it names, as they are today: "|Sophomore|Junior|"
    undergrad INTEGER NOT NULL,          -- it asks for an undergraduate and names no year
    who       TEXT NOT NULL,             -- its sentence on who can apply
    field     TEXT NOT NULL,
    skills    TEXT NOT NULL,
    majors    TEXT NOT NULL,
    gpa       REAL,
    weeks     INTEGER,
    flags     TEXT NOT NULL              -- citizen, us_person, clearance, visa_no, visa_yes, housing, rolling, ...
);
