// What the review says about one résumé, to keep or to send. data.json is written by kitty.core.resume.feedback.
#let data = json("data.json")
#let quiet = luma(35%)
#let accent = rgb("#9a4d00")
#let whole(share) = calc.round(share * 100)

#set document(title: data.title)
#set page(paper: "us-letter", margin: (x: 0.7in, top: 0.7in, bottom: 0.8in), footer: text(8pt, quiet)[
  A judgement with a range, not a measurement: nothing links it to interviews. The score is Kaleb Kim's (github.com/kalebtkim/internships).
  #h(1fr) #context counter(page).display("1 / 1", both: true)
])
#set text(font: "Source Sans 3", size: 9.5pt)
#set par(leading: 0.55em, spacing: 0.8em)
#show heading.where(level: 1): it => text(20pt, weight: "semibold", it.body)
#show heading.where(level: 2): it => block(above: 16pt, below: 8pt, text(11pt, weight: "semibold", it.body))

#let number(n) = circle(radius: 5.5pt, fill: accent, inset: 0pt, align(center + horizon, text(7.5pt, white, weight: "bold", str(n))))
#let meter(share) = block(width: 100%, height: 4pt, radius: 2pt, fill: luma(87%), align(left, block(width: share * 100%, height: 4pt, radius: 2pt, fill: black)))

#let score(one) = {
  grid(columns: (auto, 1fr), column-gutter: 12pt, align: horizon,
    text(40pt, weight: "semibold", tracking: -1pt, str(whole(one.value))),
    { strong(one.name); text(quiet)[ \ Likely #whole(one.low) to #whole(one.high) \ #one.beside] })
  for bar in one.bars.filter(bar => bar.share != none) {
    block(above: 9pt, below: 0pt, breakable: false, {
      grid(columns: (1.25in, 1fr, 16pt), column-gutter: 8pt, align: (left, horizon, right), bar.name, meter(bar.share), str(whole(bar.share)))
      if bar.why != "" { block(above: 4pt, text(8.5pt, quiet, bar.why)) }
    })
  }
}

#let row(one) = block(above: 7pt, below: 0pt, breakable: false, grid(columns: (11pt, 1fr, auto), column-gutter: 7pt,
  if one.number != none { number(one.number) },
  { strong(one.name); if one.text != "" [ \ #one.text] },
  strong(one.gain)))

#let wide = 3in
#let sheet(one) = block(stroke: 0.5pt + luma(75%), width: wide, height: wide / data.ratio, below: 10pt, {
  place(image(one.file, width: wide, alt: one.said))
  for mark in one.marks { place(dx: mark.x * wide, dy: mark.y * wide / data.ratio, number(mark.number)) }
})

#grid(columns: (1fr, auto), align: (left, right + bottom), [= #data.title], text(fill: quiet, data.date))
#if data.heading != "" [Held against *#data.heading*]#if data.said != "" [#text(fill: quiet)[. #data.said]]
#v(6pt)
#if data.scores.len() > 0 { grid(columns: (1fr,) * data.scores.len(), column-gutter: 0.5in, ..data.scores.map(score)) }
#if data.brief.len() > 0 { v(6pt); for line in data.brief { par(line) } }
#v(4pt)
#grid(columns: (1fr, wide), column-gutter: 0.3in,
  for part in data.todo [
    == #part.title
    #part.rows.map(row).join()
  ],
  { v(16pt); for one in data.pages { sheet(one) } })
#for part in data.rest [
  == #part.title
  #part.text
]
#if data.heat.len() > 0 {
  pagebreak()
  heading(level: 2)[Where recruiters look]
  text(fill: quiet)[400 simulated recruiters, 20 seconds each, the usual time. Red is the longest look, blue a glance; where there is no color, most skip it.]
  let whole = 6in
  for (at, seen) in data.heat.enumerate() {
    let page = data.pages.at(at)
    block(stroke: 0.5pt + luma(75%), width: whole, height: whole / data.ratio, above: 12pt, {
      place(image(page.file, width: whole, alt: "Page " + str(at + 1) + " of the resume"))
      place(image(seen, width: whole, height: whole / data.ratio, alt: "Colors where recruiters look on page " + str(at + 1)))
    })
  }
}
