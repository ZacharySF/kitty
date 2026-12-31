// A drawing page as print on letter paper. data.json is written by kitty.core.clean_copy: every line has its place already.
#let data = json("data.json")
#let size = data.size * 1pt

#set document(title: data.title, keywords: "rika!")
#set page(paper: "us-letter", margin: 0pt)
#set text(font: "New Computer Modern", size: size)

// A sign as if it stood between two dollar signs: it knows whether it is a letter, an operator or a bracket.
#let sign(text) = $#symbol(text)$.body
#let marks = ("\\dot": "\u{307}", "\\ddot": "\u{308}", "\\hat": "\u{302}", "\\bar": "\u{304}", "\\vec": "\u{20d7}", "\\tilde": "\u{303}", "\\check": "\u{30c}", "\\breve": "\u{306}", "\\acute": "\u{301}", "\\grave": "\u{300}", "\\mathring": "\u{30a}")
#let over = ("\\overline": math.overline, "\\underline": math.underline, "\\overbrace": math.overbrace, "\\underbrace": math.underbrace)
#let limits = ("lim", "max", "min", "sup", "inf")
#let faces = (bb: math.bb, cal: math.cal, frak: math.frak)

#let set-row(nodes) = nodes.map(node => {
  if "s" in node { let own = if node.s.clusters().len() == 1 { sign(node.s) } else { math.upright(node.s) }; if "as" in node { (faces.at(node.as))(own) } else { own } }
  else if "up" in node { if node.up.len() > 1 { math.op(node.up, limits: node.up in limits) } else { math.upright(node.up) } }
  else if "base" in node {
    let hangs = (:)
    if node.sub.len() > 0 { hangs.b = set-row(node.sub) }
    if node.sup.len() > 0 { hangs.t = set-row(node.sup) }
    math.attach(set-row(node.base), ..hangs)
  }
  else if "top" in node { math.frac(set-row(node.top), set-row(node.bottom)) }
  else if "root" in node { if node.index.len() > 0 { math.root(set-row(node.index), set-row(node.root)) } else { math.sqrt(set-row(node.root)) } }
  else if "mark" in node { let body = set-row(node.body); if node.mark in over { (over.at(node.mark))(body) } else { math.accent(body, marks.at(node.mark, default: "\u{302}")) } }
  else if "rows" in node { math.mat(delim: none, ..node.rows.map(row => row.map(set-row))) }
  else { math.lr((sign(node.open), set-row(node.body), sign(node.close)).join()) }
}).join()

#let line-of(line) = if line.math == none { line.words } else { math.equation(block: false, alt: line.words, math.display(set-row(line.math))) }

#for (at, sheet) in data.sheets.enumerate() {
  if at > 0 { pagebreak() }
  if sheet.drawn != none { place(dx: sheet.drawn.x * 1pt, dy: sheet.drawn.y * 1pt, image(sheet.drawn.file, width: sheet.drawn.w * 1pt, height: sheet.drawn.h * 1pt, alt: "What is drawn on the page")) }
  for line in sheet.lines {
    place(dx: line.x * 1pt, dy: line.y * 1pt, context {
      let wide = measure(line-of(line)).width
      // One that runs wider in print than in his hand is set a little smaller, and stays on the paper.
      let own = text(size: size * calc.min(1, line.w * 1pt / wide), top-edge: "baseline", bottom-edge: "baseline", line-of(line))
      if line.foot { own } else { let set-in = text(size: size * calc.min(1, line.w * 1pt / wide), top-edge: "bounds", bottom-edge: "bounds", line-of(line)); move(dy: -measure(set-in).height / 2, set-in) }
    })
  }
}
