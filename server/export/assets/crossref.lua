--[[ Cross-references for figures, tables, equations and sections.

  ![Caption](plot.png){#fig:plot}        [@fig:plot]            Figure 1
  : Caption {#tbl:data}                  [@tbl:data]            Table 1
  $$ E = mc^2 $$ {#eq:energy}            [@eq:energy]           Equation (1)
  ``` {.python #lst:mean caption="…"}    [@lst:mean]           Listing 1
  ## Methods {#sec:methods}              [@sec:methods]         Section 2, or “Methods” when sections aren't numbered

  Several at once work ([@fig:a; @fig:b] gives “Figures 1 and 2”), as do prefixes and
  suffixes ([see @fig:a, left]) and a bare number ([-@fig:a]).

  Every captioned figure, table and listing is numbered; equations only when labelled. LaTeX and Word
  number them natively (\caption, SEQ fields), so numbers stay right when the file is edited.

  Must run before citeproc. Set the metadata `am-number-sections: true` when Pandoc is run
  with --number-sections. Problems go to stderr as "[AMANUENSIS] kind<TAB>detail".
]]

local LABEL = {
  fig = { "Figure", "Figures" },
  tbl = { "Table", "Tables" },
  eq = { "Equation", "Equations" },
  sec = { "Section", "Sections" },
  lst = { "Listing", "Listings" },
}

local isLatex = FORMAT:match("latex") ~= nil
local isDocx = FORMAT:match("docx") ~= nil
local isHtml = FORMAT:match("html") ~= nil or FORMAT:match("epub") ~= nil
local isPlain = FORMAT:match("plain") ~= nil
local isTypst = FORMAT:match("typst") ~= nil
local NBSP = "\u{a0}"

local nativeCaptions = isLatex
if isDocx then
  for _, ext in ipairs(PANDOC_WRITER_OPTIONS.extensions or {}) do
    if ext == "native_numbering" then nativeCaptions = true end
  end
end

local labels = {} -- id -> { kind, number, title }
local anchors = {} -- every heading id -> { number, title }
local count = { fig = 0, tbl = 0, eq = 0, lst = 0 }
local numberSections = false
local bibliography = {}

local function warn(kind, detail) io.stderr:write("[AMANUENSIS] " .. kind .. "\t" .. detail .. "\n") end

local function kindOf(id) return id:match("^(%a+):.") end

local function register(id, kind, number, title)
  if id == "" or kindOf(id) ~= kind then return end
  if labels[id] then
    warn("duplicate-label", id)
  else
    labels[id] = { kind = kind, number = number, title = title }
  end
end

-- ------------------------------------------------------------------ numbering

local function hasCaption(caption) return #pandoc.utils.blocks_to_inlines(caption.long) > 0 end

local function prefixCaption(caption, label, number)
  local empty = not hasCaption(caption)
  if nativeCaptions then
    -- The writer adds “Figure 1:” itself, but only when there's some caption to add it to.
    if empty then caption.long = { pandoc.Plain({ pandoc.Str(NBSP) }) } end
    return caption
  end
  local text = pandoc.Inlines({ pandoc.Span({ pandoc.Str(label .. NBSP .. number .. (empty and "" or ":")) }, { class = "caption-label" }) })
  if empty then
    caption.long = { pandoc.Plain(text) }
    return caption
  end
  text:insert(pandoc.Space())
  local long = caption.long
  local first = long[1]
  if first.t == "Para" or first.t == "Plain" then
    text:extend(first.content)
    first.content = text
    long[1] = first
  else
    long:insert(1, pandoc.Plain(text))
  end
  caption.long = long
  return caption
end

local function numberFigure(fig)
  if fig.identifier == "" then
    fig:walk({
      Image = function(img)
        if fig.identifier == "" and kindOf(img.identifier) == "fig" then fig.identifier = img.identifier end
      end,
    })
    if fig.identifier ~= "" then
      fig.content = fig.content:walk({
        Image = function(img)
          if img.identifier == fig.identifier then
            img.identifier = ""
            return img
          end
        end,
      })
    end
  end
  if not hasCaption(fig.caption) and kindOf(fig.identifier) ~= "fig" then return fig end
  count.fig = count.fig + 1
  register(fig.identifier, "fig", tostring(count.fig))
  fig.caption = prefixCaption(fig.caption, LABEL.fig[1], tostring(count.fig))
  if isPlain then
    local text = pandoc.Inlines({ pandoc.Str("[") })
    text:extend(pandoc.utils.blocks_to_inlines(fig.caption.long))
    text:insert(pandoc.Str("]"))
    -- A diagram that couldn't be drawn is shown as its source.
    local blocks = fig.content:filter(function(b) return b.t == "CodeBlock" end)
    blocks:insert(pandoc.Para(text))
    return blocks
  end
  return fig
end

--- Older Pandoc versions leave `{#tbl:x}` at the end of a caption as text.
local function idFromCaption(tbl)
  local long = tbl.caption.long
  local last = long[#long]
  if not last or not last.content or #last.content == 0 then return end
  local str = last.content[#last.content]
  local id = str.t == "Str" and str.text:match("^{#(tbl:[^%s}]+)}$")
  if not id then return end
  last.content:remove()
  if #last.content > 0 and last.content[#last.content].t == "Space" then last.content:remove() end
  long[#long] = last
  tbl.caption.long = long
  tbl.identifier = id
end

local function numberTable(tbl)
  if tbl.identifier == "" then idFromCaption(tbl) end
  if not hasCaption(tbl.caption) and kindOf(tbl.identifier) ~= "tbl" then return tbl end
  count.tbl = count.tbl + 1
  register(tbl.identifier, "tbl", tostring(count.tbl))
  tbl.caption = prefixCaption(tbl.caption, LABEL.tbl[1], tostring(count.tbl))
  if isPlain then tbl.identifier = "" end
  return tbl
end

--- A code block with a caption (`caption="…"`) or a label. Mermaid blocks are figures by now.
local function numberListing(code)
  local caption = code.attributes.caption or ""
  code.attributes.caption = nil
  if caption == "" and kindOf(code.identifier) ~= "lst" then return code end
  count.lst = count.lst + 1
  local id = code.identifier
  register(id, "lst", tostring(count.lst))
  code.identifier = ""
  local text = pandoc.Inlines({ pandoc.Span({ pandoc.Str(LABEL.lst[1] .. NBSP .. count.lst .. (caption == "" and "" or ":")) }, { class = "caption-label" }) })
  for word in caption:gmatch("%S+") do text:extend({ pandoc.Space(), pandoc.Str(word) }) end
  local label = pandoc.Div({ pandoc.Para(text) }, pandoc.Attr("", { "listing-caption" }, isDocx and { ["custom-style"] = "Table Caption" } or {}))
  return pandoc.Div({ label, code }, pandoc.Attr(id, { "listing" }))
end

local INNER = { align = "aligned", ["align*"] = "aligned", gather = "gathered", ["gather*"] = "gathered" }

local function equationBlock(math, id, number)
  local label = "(" .. number .. ")"
  if isHtml then
    return pandoc.Div({
      pandoc.Plain({ pandoc.Span({ math }, { class = "equation-body" }), pandoc.Span({ pandoc.Str(label) }, { class = "equation-number" }) }),
    }, pandoc.Attr(id, { "equation" }))
  elseif isTypst then
    return pandoc.Div({
      pandoc.RawBlock("typst", "#grid(columns: (3em, 1fr, 3em), align: (left, center + horizon, right + horizon), [], ["),
      pandoc.Plain({ math }),
      pandoc.RawBlock("typst", "], [" .. label .. "])"),
    }, pandoc.Attr(id))
  elseif isDocx then
    -- A borderless table keeps the equation centred and its number at the margin.
    local function cell(content, align) return pandoc.Cell(content, align) end
    local row = pandoc.Row({
      cell({}, "AlignLeft"),
      cell({ pandoc.Plain({ math }) }, "AlignCenter"),
      cell({ pandoc.Plain({ pandoc.Str(label) }) }, "AlignRight"),
    })
    local body = { attr = pandoc.Attr(), body = { row }, head = {}, row_head_columns = 0 }
    local tbl = pandoc.Table(
      pandoc.Caption(),
      { { "AlignLeft", 0.08 }, { "AlignCenter", 0.84 }, { "AlignRight", 0.08 } },
      pandoc.TableHead(),
      { body },
      pandoc.TableFoot(),
      pandoc.Attr("", {}, { ["custom-style"] = "Equation" })
    )
    return pandoc.Div({ tbl }, pandoc.Attr(id))
  end
  return pandoc.Para({ math, pandoc.Space(), pandoc.Str(label) })
end

--- Find `$$…$$ {#eq:x}` in a paragraph. Labelled equations become blocks of their own.
local function numberEquations(para)
  local blocks, current, found = pandoc.Blocks({}), pandoc.Inlines({}), false
  local inlines = para.content
  local make = para.t == "Plain" and pandoc.Plain or pandoc.Para
  local function isGap(el) return el and (el.t == "Space" or el.t == "SoftBreak") end
  local function flush()
    while isGap(current[1]) do current:remove(1) end
    while isGap(current[#current]) do current:remove() end
    if #current > 0 then blocks:insert(make(current)) end
    current = pandoc.Inlines({})
  end
  local i = 1
  while i <= #inlines do
    local el = inlines[i]
    local id, rest, stop
    if el.t == "Math" and el.mathtype == "DisplayMath" then
      local j = i + 1
      while isGap(inlines[j]) do j = j + 1 end
      if inlines[j] and inlines[j].t == "Str" then
        id, rest = inlines[j].text:match("^{#(eq:[^%s}]+)}(.*)$")
        stop = j
      end
    end
    if id then
      found = true
      count.eq = count.eq + 1
      local number = tostring(count.eq)
      register(id, "eq", number)
      if isLatex then
        local tex = el.text:gsub("^%s+", ""):gsub("%s+$", ""):gsub("\n%s*\n", "\n")
        tex = tex:gsub("\\(%a+){(%a+%*?)}", function(cmd, env)
          if (cmd == "begin" or cmd == "end") and INNER[env] then return "\\" .. cmd .. "{" .. INNER[env] .. "}" end
        end)
        current:insert(pandoc.RawInline("latex", "\\begin{equation}\\label{" .. id .. "}\n" .. tex .. "\n\\end{equation}"))
      else
        flush()
        blocks:insert(equationBlock(el, id, number))
      end
      if rest ~= "" then current:insert(pandoc.Str(rest)) end
      i = stop
    else
      current:insert(el)
    end
    i = i + 1
  end
  if not found then return nil end
  flush()
  return blocks
end

local counters = {}
local function numberHeader(h)
  local title = pandoc.utils.stringify(h.content)
  local number
  if numberSections and not h.classes:includes("unnumbered") then
    for level = 1, h.level do counters[level] = counters[level] or 0 end
    counters[h.level] = counters[h.level] + 1
    for level = h.level + 1, #counters do counters[level] = nil end
    number = table.concat(counters, ".", 1, h.level)
  end
  if h.identifier ~= "" then
    anchors[h.identifier] = { number = number, title = title }
    register(h.identifier, "sec", number, title)
  end
  if isPlain and number then
    -- The plain writer doesn't number headings.
    h.content:insert(1, pandoc.Str(number .. "  "))
    return h
  end
end

local function number(doc)
  numberSections = doc.meta["am-number-sections"] == true
  for _, id in ipairs(doc.meta["am-bibliography"] or {}) do bibliography[pandoc.utils.stringify(id)] = true end
  doc.meta["am-number-sections"] = nil
  doc.meta["am-bibliography"] = nil
  doc.blocks = doc.blocks:walk({ Header = numberHeader })
  -- A labelled image without a caption is still a figure.
  doc.blocks = doc.blocks:walk({
    Para = function(p)
      if #p.content == 1 and p.content[1].t == "Image" and kindOf(p.content[1].identifier) == "fig" then
        local img = p.content[1]
        local id = img.identifier
        img.identifier = ""
        return pandoc.Figure({ pandoc.Plain({ img }) }, pandoc.Caption(), pandoc.Attr(id))
      end
    end,
  })
  doc.blocks = doc.blocks:walk({ Figure = numberFigure })
  doc.blocks = doc.blocks:walk({ Table = numberTable })
  doc.blocks = doc.blocks:walk({ CodeBlock = numberListing })
  doc.blocks = doc.blocks:walk({ Para = numberEquations, Plain = numberEquations })
  return doc
end

-- ------------------------------------------------------------------ references

local function lookup(id)
  if labels[id] then return labels[id] end
  -- [@sec:methods] also finds a heading whose automatic id is “methods”.
  local slug = id:match("^sec:(.+)$")
  if slug and anchors[slug] then
    return { kind = "sec", number = anchors[slug].number, title = anchors[slug].title, id = slug }
  end
end

local function numberInlines(id, target, before)
  local anchor = target.id or id
  if isLatex and target.kind ~= "lst" and (target.kind ~= "sec" or target.number) then
    local ref = "\\ref{" .. anchor .. "}"
    return pandoc.Inlines({ pandoc.RawInline("latex", (before and before .. "~" or "") .. (target.kind == "eq" and "(" .. ref .. ")" or ref)) })
  end
  local text = target.kind == "eq" and "(" .. target.number .. ")" or target.number
  return pandoc.Inlines({ pandoc.Link({ pandoc.Str((before and before .. NBSP or "") .. text) }, "#" .. anchor, "", { class = "xref" }) })
end

local function join(parts)
  local out = pandoc.Inlines({})
  for i, part in ipairs(parts) do
    if i > 1 and i == #parts then
      out:extend({ pandoc.Space(), pandoc.Str("and"), pandoc.Space() })
    elseif i > 1 then
      out:extend({ pandoc.Str(","), pandoc.Space() })
    end
    out:extend(part)
  end
  return out
end

--- One run of citations that are all cross-references.
local function render(cites)
  local groups = {}
  for _, c in ipairs(cites) do
    local target = lookup(c.id)
    local kind = kindOf(c.id)
    local plain = #c.prefix == 0 and #c.suffix == 0
    local last = groups[#groups]
    if last and last.kind == kind and last.plain and plain and last.numbered == (target and target.number ~= nil) and target then
      table.insert(last.items, { c = c, target = target })
    else
      table.insert(groups, { kind = kind, plain = plain and target ~= nil, numbered = target and target.number ~= nil, items = { { c = c, target = target } } })
    end
  end
  local parts = {}
  for _, g in ipairs(groups) do
    local part = pandoc.Inlines({})
    local first = g.items[1]
    if #first.c.prefix > 0 then
      part:extend(first.c.prefix)
      part:insert(pandoc.Space())
    end
    if not first.target then
      warn("missing-label", first.c.id)
      part:insert(pandoc.Strong({ pandoc.Str(LABEL[g.kind][1] .. NBSP .. "??") }))
    elseif not g.numbered then
      local titles = {}
      for _, item in ipairs(g.items) do
        table.insert(titles, { pandoc.Str("“"), pandoc.Link({ pandoc.Str(item.target.title) }, "#" .. (item.target.id or item.c.id), "", { class = "xref" }), pandoc.Str("”") })
      end
      part:extend(join(titles))
    elseif #g.items == 1 then
      part:extend(numberInlines(first.c.id, first.target, first.c.mode ~= "SuppressAuthor" and LABEL[g.kind][1] or nil))
    else
      local numbers = {}
      for _, item in ipairs(g.items) do table.insert(numbers, numberInlines(item.c.id, item.target)) end
      if first.c.mode ~= "SuppressAuthor" then part:insert(pandoc.Str(LABEL[g.kind][2] .. NBSP)) end
      part:extend(join(numbers))
    end
    part:extend(g.items[#g.items].c.suffix)
    table.insert(parts, part)
  end
  return join(parts)
end

local function Cite(cite)
  local xrefs, others = {}, pandoc.List({})
  for _, c in ipairs(cite.citations) do
    local kind = kindOf(c.id)
    if kind and LABEL[kind] and (lookup(c.id) or not bibliography[c.id]) then
      table.insert(xrefs, c)
    else
      others:insert(c)
    end
  end
  if #xrefs == 0 then return nil end
  local out = render(xrefs)
  if #others > 0 then
    -- A mixed group, [@fig:a; @smith2020]: keep the literature citation beside it.
    out:insert(pandoc.Space())
    cite.citations = others
    out:insert(cite)
  end
  return out
end

return {
  { Pandoc = number },
  { Cite = Cite },
}
