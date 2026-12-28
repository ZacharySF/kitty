//! What postings say (`job_facts`, read by `kitty.core.job_facts`), as Jobs filters by it: which
//! postings pass, how many each option would show, and the facts beside a job. The filters are
//! those of kalebtkim/internships: a posting that does not say is kept out only by a filter that
//! asks for what it would have to say.

use std::collections::HashMap;

use rusqlite::Connection;
use serde_json::{json, Map, Value};

use super::dates;
use super::filter::Filter;
use crate::ported::time::DAY;
use crate::ported::{fail, internal, py, Call, Done};

/// The query's names for them; a list is its values between bars.
pub const PARAMETERS: [&str; 15] =
    ["field", "year", "named", "pay", "paid", "due", "season", "place", "in", "skill", "major", "rule", "gpa", "extra", "at"];
/// The class years a student can be in.
const YEARS: [&str; 4] = ["Freshman", "Sophomore", "Junior", "Senior"];
const PLACES: [&str; 3] = ["remote", "hybrid", "onsite"];
/// What the person cannot take: no visa sponsorship, only with it, citizens, citizens and green cards, a clearance.
const RULES: [&str; 5] = ["visa", "sponsor", "citizen", "person", "clear"];
const EXTRAS: [&str; 8] = ["part", "full", "housing", "return", "college", "short", "long", "unpaid"];
const DUE: [(&str, Option<i64>); 5] = [("week", Some(7)), ("two", Some(14)), ("month", Some(30)), ("has", None), ("rolling", None)];
const MOST: usize = 50;

/// What is filtered on; an empty list is anything.
#[derive(Default)]
pub struct Wants {
    lists: [Vec<String>; LISTS.len()],
    years: Vec<String>,
    named: bool,
    pay: f64,
    paid: bool,
    due: String,
    rules: Vec<String>,
    gpa: Option<f64>,
    extras: Vec<String>,
}

/// The filters where a posting passes with any one of the values.
const LISTS: [&str; 7] = ["field", "season", "place", "in", "skill", "major", "at"];
/// The filters whose options are counted.
const COUNTED: [&str; 9] = ["field", "season", "place", "in", "skill", "major", "at", "year", "extra"];

fn values(call: &Call, name: &str, known: Option<&[&str]>) -> Done<Vec<String>> {
    let found: Vec<String> = call.get(name).unwrap_or("").split('|').filter(|value| !value.is_empty()).map(str::to_owned).collect();
    if found.len() > MOST || found.iter().any(|value| known.is_some_and(|known| !known.contains(&value.as_str()))) {
        return Err(fail(400, format!("Unknown {name}")));
    }
    Ok(found)
}

fn number(call: &Call, name: &str, most: f64) -> Done<Option<f64>> {
    match call.get(name).unwrap_or("") {
        "" => Ok(None),
        text => text.parse::<f64>().ok().filter(|value| (0.0..=most).contains(value)).map(Some).ok_or_else(|| fail(400, format!("Unknown {name}"))),
    }
}

fn switch(call: &Call, name: &str) -> Done<bool> {
    match call.get(name).unwrap_or("") {
        "" => Ok(false),
        "1" => Ok(true),
        _ => Err(fail(400, format!("{name} must be 1 when enabled"))),
    }
}

impl Wants {
    pub fn of(call: &Call) -> Done<Wants> {
        let due = call.get("due").unwrap_or("").to_owned();
        if !due.is_empty() && !DUE.iter().any(|(name, _)| *name == due) {
            return Err(fail(400, "Unknown due"));
        }
        let mut lists: [Vec<String>; LISTS.len()] = Default::default();
        for (at, name) in LISTS.iter().enumerate() {
            lists[at] = values(call, name, (*name == "place").then_some(&PLACES))?;
        }
        Ok(Wants {
            lists, due,
            years: values(call, "year", Some(&YEARS))?, named: switch(call, "named")?,
            pay: number(call, "pay", 1000.0)?.unwrap_or(0.0), paid: switch(call, "paid")?,
            rules: values(call, "rule", Some(&RULES))?, gpa: number(call, "gpa", 4.0)?,
            extras: values(call, "extra", Some(&EXTRAS))?,
        })
    }

    pub fn any(&self) -> bool {
        self.lists.iter().any(|list| !list.is_empty()) || !self.years.is_empty() || self.named || self.pay > 0.0 || self.paid
            || !self.due.is_empty() || !self.rules.is_empty() || self.gpa.is_some() || !self.extras.is_empty()
    }
}

/// One posting: a list is as it is stored, "|Python|C++|".
struct Posting {
    id: i64,
    /// In the order of `LISTS`.
    lists: [String; LISTS.len()],
    years: String,
    undergrad: bool,
    pay: Option<f64>,
    deadline: Option<String>,
    gpa: Option<f64>,
    weeks: Option<i64>,
    flags: String,
}

fn parts(list: &str) -> impl Iterator<Item = &str> {
    list.split('|').filter(|part| !part.is_empty())
}

impl Posting {
    fn has(&self, flag: &str) -> bool {
        parts(&self.flags).any(|found| found == flag)
    }

    fn extra(&self, name: &str) -> bool {
        match name {
            "part" => self.has("part_time"),
            "full" => self.has("full_time"),
            "return" => self.has("return_offer"),
            "college" => self.has("community_college"),
            "short" => self.weeks.is_some_and(|weeks| weeks <= 12),
            "long" => self.weeks.is_some_and(|weeks| weeks > 12),
            flag => self.has(flag),
        }
    }

    /// The filters it fails, each once, by their names in the query; two are enough to know.
    fn fails(&self, wants: &Wants, today: &str, until: Option<&str>) -> Vec<&'static str> {
        let mut failed = Vec::new();
        for (at, name) in LISTS.iter().enumerate() {
            if !wants.lists[at].is_empty() && !parts(&self.lists[at]).any(|own| wants.lists[at].iter().any(|wanted| wanted == own)) {
                failed.push(*name);
            }
        }
        let silent = self.years.is_empty() && !self.undergrad;
        let year = wants.years.is_empty() && !wants.named || parts(&self.years).any(|own| if wants.years.is_empty() { YEARS.contains(&own) } else { wants.years.iter().any(|wanted| wanted == own) })
            || !wants.named && (self.undergrad || silent);
        if !year {
            failed.push("year");
        }
        if self.pay.unwrap_or(0.0) < wants.pay || wants.paid && self.pay.is_none() {
            failed.push("pay");
        }
        let due = match wants.due.as_str() {
            "" => true,
            "rolling" => self.has("rolling"),
            _ => self.deadline.as_deref().is_some_and(|day| until.is_none_or(|until| (today..=until).contains(&day))),
        };
        if !due {
            failed.push("due");
        }
        let ruled = wants.rules.iter().any(|rule| match rule.as_str() {
            "visa" => self.has("visa_no"),
            "sponsor" => !self.has("visa_yes"),
            "citizen" => self.has("citizen"),
            "person" => self.has("citizen") || self.has("us_person"),
            _ => self.has("clearance"),
        });
        if ruled || wants.gpa.zip(self.gpa).is_some_and(|(own, asked)| asked > own) {
            failed.push("rule");
        }
        if !wants.extras.is_empty() && !wants.extras.iter().any(|extra| self.extra(extra)) {
            failed.push("extra");
        }
        failed
    }

    fn count(&self, name: &'static str, counts: &mut HashMap<&'static str, HashMap<String, i64>>) {
        let counts = counts.entry(name).or_default();
        let mut add = |value: &str| match counts.get_mut(value) {
            Some(count) => *count += 1,
            None => { counts.insert(value.to_owned(), 1); }
        };
        match name {
            "year" => parts(&self.years).filter(|year| YEARS.contains(year)).for_each(&mut add),
            "extra" => EXTRAS.iter().filter(|extra| self.extra(extra)).for_each(|extra| add(extra)),
            _ => parts(&self.lists[LISTS.iter().position(|list| *list == name).expect("a list")]).for_each(&mut add),
        }
    }
}

/// The postings `filter` lists, with what each says.
fn postings(conn: &Connection, filter: &Filter) -> Done<Vec<Posting>> {
    let (clause, params) = filter.where_()?;
    let mut statement = conn.prepare(&format!(
        "SELECT j.id, f.field, f.seasons, f.place, f.states, f.skills, f.majors, c.display_name, f.years, f.undergrad, f.pay_high,
                substr(COALESCE(j.deadline_at, j.source_deadline_at, f.deadline), 1, 10), f.gpa, f.weeks, f.flags
           FROM jobs j JOIN companies c ON c.id = j.company_id LEFT JOIN applications a ON a.job_id = j.id
           LEFT JOIN job_facts f ON f.job_id = j.id{clause}"))?;
    let found = statement.query_map(rusqlite::params_from_iter(params), |row| {
        let text = |at: usize| row.get::<_, Option<String>>(at).map(Option::unwrap_or_default);
        Ok(Posting {
            id: row.get(0)?,
            lists: [text(1)?, text(2)?, text(3)?, text(4)?, text(5)?, text(6)?, text(7)?],
            years: text(8)?, undergrad: row.get::<_, Option<bool>>(9)?.unwrap_or(false), pay: row.get(10)?, deadline: row.get(11)?,
            gpa: row.get(12)?, weeks: row.get(13)?, flags: text(14)?,
        })
    })?.collect::<Result<Vec<_>, _>>()?;
    Ok(found)
}

/// Which postings pass, and for each counted filter how many of each value it would show: a
/// posting that only one filter keeps out still counts for the options of that one.
fn sift(conn: &Connection, filter: &Filter, wants: &Wants, mut counts: Option<&mut HashMap<&'static str, HashMap<String, i64>>>) -> Done<Vec<i64>> {
    let now = dates::now();
    let today = now.date().iso();
    let until = match DUE.iter().find(|(name, _)| *name == wants.due) {
        Some((_, Some(days))) => Some(now.add(days * DAY)?.date().iso()),
        _ => None,
    };
    let mut passed = Vec::new();
    for posting in postings(conn, filter)? {
        let failed = posting.fails(wants, &today, until.as_deref());
        if failed.is_empty() {
            passed.push(posting.id);
        }
        if let Some(counts) = counts.as_deref_mut() {
            match failed[..] {
                [] => COUNTED.iter().for_each(|name| posting.count(name, counts)),
                [only] if COUNTED.contains(&only) => posting.count(only, counts),
                _ => {}
            }
        }
    }
    Ok(passed)
}

/// Leave only the postings that pass in `filter`.
pub fn narrow(conn: &Connection, filter: &mut Filter, wants: &Wants) -> Done<()> {
    if wants.any() {
        filter.ids = Some(sift(conn, filter, wants, None)?);
    }
    Ok(())
}

/// `GET /api/jobs/facets`: how many pass, and the values of each counted filter with how many
/// jobs each would show, most first.
pub fn facets(conn: &Connection, filter: &Filter, wants: &Wants) -> Done<Value> {
    let mut counts = HashMap::new();
    let mut out = Map::new();
    out.insert("total".into(), sift(conn, filter, wants, Some(&mut counts))?.len().into());
    for name in COUNTED {
        let mut found: Vec<(String, i64)> = counts.remove(name).unwrap_or_default().into_iter().collect();
        found.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        out.insert(name.into(), json!(found));
    }
    Ok(Value::Object(out))
}

/// `kitty.core.job_facts.listed`: the facts of each of these jobs that was read.
pub fn listed(conn: &Connection, ids: &[i64]) -> Done<HashMap<i64, Value>> {
    let found = crate::ported::db::rows(conn, "SELECT * FROM job_facts WHERE job_id IN (SELECT value FROM json_each(?))", [json!(ids).to_string()])?;
    found.into_iter().map(|mut row| {
        let id = row.remove("job_id").and_then(|id| id.as_i64()).ok_or_else(internal)?;
        row.remove("read_from");
        for name in ["seasons", "states", "years", "skills", "majors", "flags"] {
            let list = row.get(name).and_then(Value::as_str).ok_or_else(internal)?;
            let list = json!(parts(list).collect::<Vec<_>>());
            row.insert(name.into(), list);
        }
        let undergrad = py::truthy(row.get("undergrad").ok_or_else(internal)?);
        row.insert("undergrad".into(), undergrad.into());
        Ok((id, Value::Object(row)))
    }).collect()
}
