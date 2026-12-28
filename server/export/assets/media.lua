-- Hands the images Amanuensis has already vetted (media/image1.png…, in the working folder)
-- to Pandoc's media bag, so the writer can stay sandboxed.
function Image(el)
  local name = el.src:match("^media/([%w]+%.%w+)$")
  if not name then return nil end
  local file = io.open("media/" .. name, "rb")
  if not file then return nil end
  pandoc.mediabag.insert(el.src, nil, file:read("a"))
  file:close()
end
