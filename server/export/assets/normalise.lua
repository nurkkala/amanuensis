-- Runs right after a document is read. Turns the harmless HTML people write in Markdown
-- (<br>, <sub>, <u>, a <table>…) into native Pandoc elements, so it works in Word and PDF
-- as well as on the web, and removes everything else that is raw.
-- `<!-- intent: … -->` becomes a Div of class "purpose-note", which the caller keeps or drops.

local WRAP = {
  sub = pandoc.Subscript,
  sup = pandoc.Superscript,
  u = pandoc.Underline,
  ins = pandoc.Underline,
  s = pandoc.Strikeout,
  del = pandoc.Strikeout,
  strike = pandoc.Strikeout,
  b = pandoc.Strong,
  strong = pandoc.Strong,
  i = pandoc.Emph,
  em = pandoc.Emph,
  mark = function(content) return pandoc.Span(content, { class = "mark" }) end,
  kbd = function(content) return pandoc.Span(content, { class = "kbd" }) end,
  small = function(content) return pandoc.Span(content) end,
}

local function trim(s) return (s:gsub("^%s+", ""):gsub("%s+$", "")) end

local function opening(el)
  return el.t == "RawInline" and el.format == "html" and el.text:match("^<(%a+)[^>]*>$")
end

local function closing(el)
  return el.t == "RawInline" and el.format == "html" and el.text:match("^</(%a+)%s*>$")
end

local function Inlines(inlines)
  local out, i = pandoc.Inlines({}), 1
  while i <= #inlines do
    local el = inlines[i]
    if el.t ~= "RawInline" then
      out:insert(el)
    else
      local tag = opening(el)
      tag = tag and tag:lower()
      if tag == "br" then
        out:insert(pandoc.LineBreak())
      elseif tag and WRAP[tag] then
        local depth, close = 1, nil
        for j = i + 1, #inlines do
          local o, c = opening(inlines[j]), closing(inlines[j])
          if o and o:lower() == tag then depth = depth + 1 end
          if c and c:lower() == tag then depth = depth - 1 end
          if depth == 0 then close = j break end
        end
        if close then
          local inner = pandoc.Inlines({})
          for j = i + 1, close - 1 do inner:insert(inlines[j]) end
          out:insert(WRAP[tag](Inlines(inner)))
          i = close
        end
      end
      -- Anything else raw (comments, unknown tags) is dropped; the text between tags stays.
    end
    i = i + 1
  end
  return out
end

local function RawBlock(el)
  if el.format ~= "html" then return {} end
  local note = el.text:match("^%s*<!%-%-%s*intent:%s*(.-)%s*%-%->%s*$")
  if note then
    if note == "" then return {} end
    return pandoc.Div({ pandoc.Para(pandoc.Inlines(note)) }, { class = "purpose-note" })
  end
  local html = el.text:gsub("<!%-%-.-%-%->", "")
  for _, tag in ipairs({ "script", "style", "iframe", "object", "video", "audio" }) do
    local any = tag:gsub("%a", function(c) return "[" .. c .. c:upper() .. "]" end)
    html = html:gsub("<" .. any .. "[%s>].-</" .. any .. "%s*>", ""):gsub("</?" .. any .. "[^>]*>", "")
  end
  html = trim(html)
  if html == "" then return {} end
  -- Reading with an empty file list keeps the reader from fetching anything (e.g. an <iframe>).
  local ok, doc = pcall(pandoc.read, html, "html", nil, {})
  if ok then return doc.blocks end
  return {}
end

return {
  { RawBlock = RawBlock },
  { Inlines = Inlines },
}
