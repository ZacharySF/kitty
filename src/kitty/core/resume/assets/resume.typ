// One résumé, ten looks. Data comes from data.json (written by resumekit.build). The look and the spacing
// density (0 tight … 1 roomy) come from --input, else from "look" in data.json. Every value a density can
// move stays inside the safe ranges listed in references/layout.md.

#let data = json("data.json")
#let input(key, fallback) = sys.inputs.at(key, default: data.look.at(key, default: fallback))
#let look = input("template", "classic")
#let density = float(input("density", "0.5"))
#let paper = (letter: "us-letter", a4: "a4").at(input("page", "letter"))
#let dates-at = input("dates", "right")
#let title-or-org = input("lead", "title")
#let ink = black
#let accent = if input("accent", "") == "" { ink } else { rgb(input("accent", "")) }
#let quiet = luma(20%)
#let mix(tight, loose) = tight + (loose - tight) * density

#let serif = "Source Serif 4"
#let sans = "Source Sans 3"
#let times = "TeX Gyre Termes"
#let office = "Carlito" // the widths and shapes of Calibri

// (tight, loose) pairs, moved together by density. leading is baseline to cap height; section, entry and
// bullet are the space added on top of leading. Sizes keep x-height at or above 4.5pt, margins keep lines under
// about 110 characters; house, the dense one, trades that for up to 125.
#let looks = (
  classic: (font: serif, size: (10pt, 10.6pt), leading: (0.53em, 0.66em), x: (0.8in, 1in), y: (0.6in, 0.85in),
    section: (8pt, 15pt), entry: (4pt, 9pt), bullet: (0.3pt, 2.6pt), name: 21pt),
  house: (font: times, size: (10.2pt, 11pt), leading: (0.49em, 0.6em), x: (0.52in, 0.8in), y: (0.5in, 0.7in),
    section: (6.5pt, 11pt), entry: (4pt, 7.5pt), bullet: (0pt, 1.6pt), name: 20pt),
  office: (font: office, size: (11pt, 11.8pt), leading: (0.57em, 0.7em), x: (0.85in, 1in), y: (0.65in, 0.9in),
    section: (8pt, 14.5pt), entry: (4pt, 8.5pt), bullet: (0.3pt, 2.4pt), name: 20pt),
  modern: (font: sans, size: (10.2pt, 11pt), leading: (0.53em, 0.67em), x: (1in, 1.15in), y: (0.65in, 0.9in),
    section: (8.5pt, 16pt), entry: (4.5pt, 9.5pt), bullet: (0.3pt, 2.8pt), name: 24pt),
  ledger: (font: serif, size: (10pt, 10.6pt), leading: (0.53em, 0.66em), x: (0.76in, 0.9in), y: (0.65in, 0.85in),
    section: (8pt, 15pt), entry: (4.5pt, 9.5pt), bullet: (0.3pt, 2.6pt), name: 22pt),
  compact: (font: serif, size: (10pt, 10.2pt), leading: (0.49em, 0.56em), x: (0.82in, 0.88in), y: (0.5in, 0.65in),
    section: (5pt, 9.5pt), entry: (2.5pt, 5.5pt), bullet: (0pt, 1pt), name: 17pt),
  academic: (font: "Libertinus Serif", size: (10.8pt, 11.5pt), leading: (0.56em, 0.68em), x: (0.9in, 1in), y: (0.9in, 1in),
    section: (10pt, 16pt), entry: (5pt, 9pt), bullet: (0.5pt, 2.8pt), name: 20pt),
  executive: (font: sans, size: (10.5pt, 11.2pt), leading: (0.58em, 0.7em), x: (1in, 1.15in), y: (0.8in, 0.95in),
    section: (11pt, 18pt), entry: (6pt, 11pt), bullet: (0.8pt, 3.5pt), name: 25pt),
  signature: (font: serif, size: (10pt, 10.6pt), leading: (0.53em, 0.67em), x: (0.76in, 0.92in), y: (0.7in, 0.9in),
    section: (7pt, 13pt), entry: (5pt, 9.5pt), bullet: (0.3pt, 2.8pt), name: 27pt),
  plain: (font: sans, size: (10.5pt, 11.2pt), leading: (0.55em, 0.68em), x: (1.05in, 1.15in), y: (0.75in, 0.95in),
    section: (8pt, 14pt), entry: (5pt, 9pt), bullet: (0.3pt, 2pt), name: 16pt),
)
#let t = looks.at(look)
#let size = mix(..t.size)
#let lead = mix(..t.leading).em * size
#let gap-section = lead + mix(..t.section)
#let gap-entry = lead + mix(..t.entry)
#let gap-bullet = lead + mix(..t.bullet)
#let gap-heading = lead * 0.8 + 2.5pt + 2pt * density
#let margin-column = if look == "academic" { 1.42in } else { 1.2in }
#let gutter = 0.2in
#let columned = look in ("ledger", "academic")
#let hanging = look == "signature"

#set document(title: data.name + " – " + data.kind, author: data.name)
#set page(
  paper: paper,
  margin: (x: mix(..t.x), y: mix(..t.y)),
  footer: context if counter(page).final().first() > 1 and look != "plain" {
    set text(size: 0.85em, fill: quiet)
    if counter(page).get().first() > 1 [#data.name #h(1fr) #counter(page).display("1 of 1", both: true)]
  },
)
#set text(font: t.font, size: size, fill: ink, lang: data.lang, region: data.region, hyphenate: false,
  number-width: if look == "house" { "tabular" } else { "proportional" }, ligatures: false)  // the narrow 1 of the Times look reads as an l
#set par(leading: lead, spacing: lead, justify: false)
#set list(marker: [•], indent: (house: 0.4em, office: 0.9em).at(look, default: 0pt), body-indent: 0.6em, spacing: gap-bullet)
// A number stays with its unit. A box, not a no-break space, so extracted text keeps its plain space.
#show regex("[\\d][\\d.,]* (?:°[CF]|[pnµμmkMG]?(?:A|V|W|Hz|Ω|F|H|s|m|g|J|Pa)|[KMGT]?B|[KMG]?bps|cm|min|h|lbs?|ft|dBm?|psi|rpm|mph)\\b|\\d+ [ap]\\.m\\."): it => box(it)

#let runs(parts) = for part in parts {
  let body = part.text
  if part.bold { body = strong(body) }
  if part.italic { body = emph(body) }
  if part.url != none { body = link(part.url, body) }
  body
}
#let present(..items) = items.pos().filter(item => item not in (none, "", []))
#let maybe-link(url, body) = if url == none { body } else { link(url, body) }
// Printed, not hidden behind the title: text extraction drops link annotations.
#let address(url) = box(link(url, url.replace(regex("^https?://(www\\.)?"), "").trim("/", at: end)))
#let small-caps(body, tracking: 0.05em) = text(tracking: tracking, smallcaps(body))

// ---- header -------------------------------------------------------------------------------

// As few rows as fit, and those as even as they can be, so no row starts or ends on a separator.
#let contact(separator) = layout(space => {
  let items = data.contact.map(item => box(maybe-link(item.url, item.text)))
  if items.len() == 1 { return maybe-link(data.contact.first().url, data.contact.first().text) }  // no box, so a long one can wrap
  let rows(limit) = {
    let made = ()
    for item in items {
      if made.len() > 0 and measure((..made.last(), item).join(separator)).width <= limit { made.last().push(item) } else { made.push((item,)) }
    }
    made
  }
  let best = rows(space.width)
  if best.len() > 1 { best = range(1, 41).map(i => rows(space.width * i / 40)).find(made => made.len() == best.len()) }
  best.map(row => row.join(separator)).join(linebreak())
})

#let header = {
  let centred = look in ("classic", "house", "office")
  let name = {
    set par(leading: 0.4em)
    let face = (
      classic: (weight: "semibold"), house: (weight: "bold"), office: (weight: "bold"), modern: (weight: "bold", tracking: -0.01em),
      ledger: (weight: "semibold"), compact: (weight: "bold"), academic: (weight: "bold"),
      executive: (font: serif, weight: "semibold", tracking: -0.01em),
      signature: (font: "Source Serif 4 Display", weight: "regular", tracking: -0.015em), plain: (weight: "bold"),
    ).at(look)
    show heading: set text(size: t.name, fill: accent, ..face)
    show heading: set block(above: 0pt, below: 0pt)
    heading(level: 1, outlined: false, bookmarked: false, data.name)
  }
  let separator = if look in ("classic", "house", "office", "compact", "plain") { [ | ] } else { [ #h(0.15em)·#h(0.15em) ] }
  set align(center) if centred
  name
  if data.headline != "" {
    block(above: t.name * 0.42, below: 0pt, text(size: 1.1em, fill: if look == "plain" { ink } else { quiet },
      font: if look == "executive" { sans } else { t.font }, data.headline))
  }
  block(above: if data.headline != "" { 1em } else { t.name * 0.46 }, below: 0pt, width: 100%,
    text(size: if look == "plain" { 1em } else { 0.95em }, contact(separator)))
}

// ---- section headings ---------------------------------------------------------------------

#let hairline = line(length: 100%, stroke: 0.5pt + accent)
#show heading.where(level: 2): it => {
  let above = gap-section
  if look == "classic" {
    block(above: above, below: gap-heading, width: 100%, {
      text(size: 1.14em, weight: "semibold", fill: accent, small-caps(it.body))
      v(3pt, weak: true); hairline })
  } else if look in ("house", "office") {
    block(above: above, below: gap-heading, width: 100%, {
      text(size: 1.12em, weight: "bold", fill: accent, upper(it.body))
      v(3pt, weak: true); line(length: 100%, stroke: 0.7pt + accent) })
  } else if look == "modern" {
    block(above: above, below: gap-heading, width: 100%, {
      text(size: 1.16em, weight: "semibold", fill: accent, it.body)
      h(0.6em)
      box(width: 1fr, baseline: -0.28em, line(length: 100%, stroke: 0.5pt + luma(45%))) })
  } else if look == "ledger" {
    block(above: above, below: gap-heading, width: 100%, {
      hairline; v(4pt, weak: true)
      text(size: 1.1em, weight: "semibold", fill: accent, it.body) })
  } else if look == "compact" {
    block(above: above, below: gap-heading, width: 100%, {
      text(size: 1em, weight: "bold", fill: accent, tracking: 0.03em, upper(it.body))
      v(2.2pt, weak: true); line(length: 100%, stroke: 0.5pt + accent) })
  } else if look == "academic" {
    block(above: above, below: gap-heading, text(size: 1.16em, weight: "bold", fill: accent, small-caps(tracking: 0.03em, it.body)))
  } else if look == "executive" {
    block(above: above, below: gap-heading, width: 100%, {
      text(font: serif, size: 1.22em, weight: "semibold", fill: accent, it.body)
      v(4pt, weak: true); line(length: 100%, stroke: 0.5pt + luma(45%)) })
  } else if look == "signature" {
    block(above: 0pt, below: 0pt, text(font: sans, size: 0.98em, weight: "semibold", fill: accent, it.body))
  } else {
    block(above: above, below: gap-heading, text(size: 1.06em, weight: "bold", upper(it.body)))
  }
}

// ---- entries ------------------------------------------------------------------------------

#let tags(entry) = entry.tags.join(", ")
#let when(entry) = if entry.dates == "" { none } else { text(number-width: "tabular", entry.dates) }
#let spread(left, right) = if right in (none, "", []) { left } else { [#left#h(1em) #h(1fr) #box(right)] }  // at least 1em, or a full line fuses with its date
#let dated(left, entry) = {
  if entry.dates == "" { left }
  else if dates-at == "inline" { [#left | #when(entry)] }
  else if look == "plain" { left; linebreak(); when(entry) }
  else { spread(left, when(entry)) }
}

// The address follows on the same line when everything fits, else takes its own line without a separator.
#let beside-address(left, url, right) = if url == none { spread(left, right) } else {
  layout(space => {
    let whole = [#left | #address(url)]
    let used = measure(whole).width + if right == none { 0pt } else { measure(right).width + 1.5em.to-absolute() }
    if used <= space.width { spread(whole, right) } else { spread(left, right); linebreak(); address(url) }
  })
}

#let bullets(entry) = if entry.bullets.len() > 0 {
  block(above: gap-bullet, below: 0pt, list(..entry.bullets.map(runs)))
}

#let two-line(entry, first) = {
  let title = strong(runs(entry.title))
  let org = if entry.org == "" { none } else { entry.org }
  let (first, second) = if first == "org" and org != none { (strong(org), emph(runs(entry.title))) } else { (title, if org != none { emph(org) }) }
  if entry.tags.len() > 0 { first = [#first | #text(fill: quiet, tags(entry))] }
  let place = if entry.location == "" { none } else { emph(entry.location) }
  if second == none and place != none { second = place; place = none }
  if entry.url != none { second = if second == none { address(entry.url) } else [#second | #address(entry.url)] }
  if dates-at == "inline" and entry.dates != "" {
    if second == none { first = [#first | #when(entry)] } else {
      second = [#second#if place != none [, #place] | #when(entry)]
      place = none
    }
  }
  spread(first, if dates-at == "right" { when(entry) })
  if second != none { linebreak(); spread(second, place) }
}

#let one-line(entry, first) = {
  let title = strong(runs(entry.title))
  let parts = if first == "org" and entry.org != "" { (strong(entry.org), runs(entry.title), entry.location) } else { (title, entry.org, entry.location) }
  let left = present(..parts).join(", ")
  if entry.tags.len() > 0 { left = [#left | #text(fill: quiet, tags(entry))] }
  if dates-at == "inline" and entry.dates != "" { left = [#left | #when(entry)] }
  let right = if dates-at == "right" { when(entry) }
  beside-address(left, entry.url, right)
}

// The house look: "Organisation — Role | tools", tools standing in for dates unless dates are asked for. With the title first, as projects want it, only the title is bold.
// An address takes the right edge when no date stands there.
#let house-line(entry, first) = {
  let title = runs(entry.title)
  let left = if entry.org == "" { strong(title) } else if first == "title" [#strong(title) — #entry.org] else { strong[#entry.org — #title] }
  if entry.tags.len() > 0 { left = [#left | #tags(entry)] }
  if dates-at == "inline" and entry.dates != "" or dates-at == "none" and entry.tags.len() == 0 and entry.dates != "" { left = [#left | #when(entry)] }
  let right = if dates-at == "right" { when(entry) }
  if right != none or entry.url == none { beside-address(left, entry.url, right) } else { spread(left, address(entry.url)) }
}
#let house-school(entry) = {
  let note = if entry.note.len() > 0 [ | #runs(entry.note)]
  let (whole, date) = ([#strong[#entry.org — #runs(entry.title)]#note], when(entry))
  layout(space => {
    let fits(left, right) = measure(left).width + if right == none { 0pt } else { measure(right).width + 1.5em.to-absolute() } <= space.width
    if entry.location == "" and fits(whole, date) { spread(whole, date) } else {
      let (degree, place) = (emph(runs(entry.title)), if entry.location != "" { emph(entry.location) })
      spread(strong(entry.org), date)
      linebreak()
      if fits([#degree#note], place) { spread([#degree#note], place) } else {
        spread(degree, place)
        linebreak()
        runs(entry.note)  // a long one, such as a list of courses, takes a row of its own
      }
    }
  })
}

#let plain-lines(entry) = {
  dated({
    strong(runs(entry.title))
    if entry.org != "" [, #entry.org]
    if entry.location != "" [, #entry.location]
  }, entry)
  if entry.tags.len() > 0 { linebreak(); [Tools: #tags(entry)] }
  if entry.url != none { linebreak(); address(entry.url) }
}

#let head(entry, section) = {
  let first = if section.lead != "" { section.lead } else { title-or-org }
  if look == "house" { if section.school and entry.org != "" { house-school(entry) } else { house-line(entry, first) } }
  else if look in ("compact", "office") { one-line(entry, first) }
  else if look == "plain" { plain-lines(entry) }
  else if columned { one-line(if dates-at == "inline" { entry } else { (..entry, dates: "") }, first) }
  else { two-line(entry, first) }
}

#let entry-body(entry, section) = {
  if entry.roles.len() == 0 { block(above: 0pt, below: 0pt, sticky: entry.bullets.len() > 0, head(entry, section)) }
  else {
    block(above: 0pt, below: 0pt, sticky: true, dated(strong(entry.org) + if entry.location != "" [, #entry.location], entry))
  }
  let said = look == "house" and section.school and entry.org != "" and entry.roles.len() == 0  // beside the degree
  if entry.note.len() > 0 and not said { block(above: lead, below: 0pt, sticky: entry.bullets.len() + entry.roles.len() > 0, runs(entry.note)) }
  bullets(entry)
  for role in entry.roles {
    block(above: lead + (gap-entry - lead) * 0.6, below: 0pt, breakable: role.bullets.len() > 3, {
      block(above: 0pt, below: 0pt, sticky: true, dated(strong(emph(runs(role.title))), role))
      if role.note.len() > 0 { block(above: lead, below: 0pt, sticky: true, runs(role.note)) }
      bullets(role)
    })
  }
}

#let entries(section) = for (i, entry) in section.entries.enumerate() {
  let above = if i == 0 { 0pt } else { gap-entry }
  if columned {
    block(above: above, below: 0pt, breakable: entry.bullets.len() > 3 or entry.roles.len() > 0, grid(columns: (margin-column, 1fr), column-gutter: gutter,
      if dates-at != "inline" { text(size: 0.93em, fill: quiet, when(entry)) }, entry-body(if entry.roles.len() > 0 and dates-at != "inline" { (..entry, dates: "") } else { entry }, section)))
  } else { block(above: above, below: 0pt, breakable: entry.bullets.len() > 3 or entry.roles.len() > 0, entry-body(entry, section)) }
}

#let inset(body) = if columned { pad(left: margin-column + gutter, body) } else { body }

// Skills in a row; a name such as "AMD ROCm Certified Associate" moves to the next row whole. A very long one may still wrap.
#let named(items) = items.map(item => if item.clusters().len() <= 60 { box(item) } else { item }).join(", ")

#let section-body(section) = {
  if section.kind == "text" { inset(block(above: 0pt, below: 0pt, runs(section.text))) }
  else if section.kind == "entries" { entries(section) }
  else if section.kind == "groups" {
    for (i, group) in section.groups.enumerate() {
      block(above: if i == 0 { 0pt } else { gap-bullet }, below: 0pt,
        if columned { grid(columns: (margin-column, 1fr), column-gutter: gutter, text(weight: "semibold", group.label), named(group.items)) }
        else { par(hanging-indent: if look in ("plain", "house") { 0pt } else { 1em }, [*#group.label:* #named(group.items)]) })
    }
  } else if look == "academic" {
    for (i, item) in section.items.enumerate() {
      inset(block(above: if i == 0 { 0pt } else { lead + mix(3pt, 5.5pt) }, below: 0pt, par(hanging-indent: 1.4em, runs(item))))
    }
  } else if section.items.len() == 1 { inset(block(above: 0pt, below: 0pt, runs(section.items.first()))) }
  else { inset(block(above: 0pt, below: 0pt, list(..section.items.map(runs)))) }
}

// ---- page ---------------------------------------------------------------------------------

#header
#if look == "signature" { v(gap-section * 0.55) }
#for section in data.sections {
  if section.newpage { pagebreak(weak: true) }
  if hanging {
    block(above: gap-section, below: 0pt, width: 100%, {
      line(length: 100%, stroke: 0.5pt + luma(45%))
      v(gap-section * 0.55, weak: true)
      grid(columns: (margin-column, 1fr), column-gutter: gutter, heading(level: 2, section.title), section-body(section))
    })
  } else {
    heading(level: 2, section.title)
    section-body(section)
  }
}
