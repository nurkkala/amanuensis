/* Show a card for every link that stays on the page: a glossary term, a role, a citation,
 * or a section, figure, or table. The card says what the link points at and offers every
 * place the reader might go from it.
 *
 * `glossary` asks for the page's own card rather than the browser's tooltip, which
 * appears after a delay nothing shortens. Four kinds of link get one, from the same card,
 * so a reader learns one behavior for the page:
 *
 *   a link to a `#g-` anchor   the term and its definition, with the entry's own links
 *                              (where the term is discussed, the sources it cites)
 *   a link to an `#r-` anchor  the role and its row's "What they do here" cell, as `roles` asks
 *   a citation to `#src-N`     the reference entry, its URLs live and labeled by domain
 *   a link to a heading, a     the target's label and title, then the opening sentence of a
 *   figure, or a table         section or the caption of a figure or table
 *
 * The click on the link goes where it always went. The card is the way to go anywhere
 * else: its first line names the click's destination and is itself a link, and every link
 * inside it is live. So the card holds still once shown, waits a moment after the pointer
 * leaves the link, and stays open while the pointer is over it. Keyboard focus reaches it
 * too, because it is placed in the document directly after its link: Tab moves from the
 * link into the card's links and on to the text beyond, and Escape closes it. On a touch
 * screen, with no hover, the first tap on a link shows the card and a second follows the
 * link. Nurk overturned the earlier preview-only card on 2026-10-01, to let a reader choose
 * between a term's definition, its discussion, and its source.
 *
 * Links inside the glossary, the roles table, the references, and the rail get no card
 * where it would only repeat the entry the reader is already looking at. The styling lives
 * in the stylesheet under `.tip`. Appended by the build after the body, beside zoom.js.
 *
 * This file is the house's one card. Its first half is an engine, `window.houseCard`, that
 * creates, places, holds, and closes a card, and `derive`'s poster and `ladder` build it into
 * their pages rather than carrying their own. A page that wires its own elements sets
 * `window.houseCardManual = true` before this script and calls
 * `houseCard.attach(el, render, options)`, where `render` fills `houseCard.tip`. The options:
 *
 *   wait   milliseconds the pointer rests before the card opens (default 0)
 *   body   true to keep the card at the end of <body> rather than after its element
 *   tap    false where a click on the element already means something else, so a first tap
 *          on a touch screen does not open the card (default true)
 *
 * A card for an element inside an SVG always goes to <body>, since HTML placed in an SVG does
 * not render, and Tab therefore cannot reach that card's links.
 */
(function () {
  "use strict";
  // ---- the engine: one card, whoever asks for it ----------------------------------------
  var tip = document.createElement("span");
  tip.className = "tip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  var owner = null;      // the element whose card is showing
  var timer = null;      // the pending hide, cancelled if the pointer reaches the card
  var pending = null;    // the pending open, while the pointer rests on an element with a wait
  var quiet = null;      // an element getting focus back from Escape, which must not reopen it
  var touch = window.matchMedia && window.matchMedia("(hover: none)").matches;

  // Placed after its element, the card is positioned against whatever box contains it.
  function position(el) {
    var r = el.getBoundingClientRect();
    var op = tip.offsetParent;
    var base = (!op || op === document.body || op === document.documentElement)
      ? { left: -window.scrollX, top: -window.scrollY }
      : op.getBoundingClientRect();
    var width = document.documentElement.clientWidth;
    var x = Math.max(12, Math.min(r.left, width - tip.offsetWidth - 12));
    tip.style.left = (x - base.left) + "px";
    tip.style.top = (r.bottom + 6 - base.top) + "px";
  }

  function show(el, render, options) {
    clearTimeout(timer);
    clearTimeout(pending);
    if (owner !== el) {
      tip.textContent = "";
      render();
      if ((options && options.body) || el.closest("svg")) { document.body.appendChild(tip); }
      else { el.after(tip); }
      owner = el;
    }
    tip.hidden = false;
    position(el);
  }
  function hide() { clearTimeout(timer); clearTimeout(pending); tip.hidden = true; owner = null; }
  function later() { clearTimeout(timer); clearTimeout(pending); timer = setTimeout(hide, 250); }

  tip.addEventListener("mouseenter", function () { clearTimeout(timer); });
  tip.addEventListener("mouseleave", later);
  tip.addEventListener("focusout", function (e) {
    if (!tip.contains(e.relatedTarget) && e.relatedTarget !== owner) { later(); }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      clearTimeout(pending);
      if (tip.hidden) { return; }
      var el = owner;
      var inside = tip.contains(document.activeElement);
      hide();
      if (el && inside) { quiet = el; el.focus(); quiet = null; }
    }
  });
  window.addEventListener("resize", hide);

  function attach(el, render, options) {
    var wait = (options && options.wait) || 0;
    el.addEventListener("mouseenter", function () {
      clearTimeout(timer);
      clearTimeout(pending);
      if (wait) { pending = setTimeout(function () { show(el, render, options); }, wait); }
      else { show(el, render, options); }
    });
    el.addEventListener("mouseleave", later);
    el.addEventListener("focus", function () { if (quiet !== el) { show(el, render, options); } });
    el.addEventListener("blur", function (e) { if (!tip.contains(e.relatedTarget)) { later(); } });
    if (touch && !(options && options.tap === false)) {
      el.addEventListener("click", function (e) {
        if (owner !== el || tip.hidden) { e.preventDefault(); show(el, render, options); }
      });
    }
  }

  window.houseCard = { tip: tip, attach: attach, show: show, hide: hide };
  if (window.houseCardManual) { return; }

  // ---- the page's own links ---------------------------------------------------------------
  // Copy nodes rather than text: textContent runs each MathML formula together with its
  // TeX annotation, so $c$ reads "cc". Ids are dropped from the copy so none is duplicated.
  function copy(n) {
    var c = n.cloneNode(true);
    if (c.nodeType === 1) {
      c.removeAttribute("id");
      Array.prototype.forEach.call(c.querySelectorAll("[id]"), function (el) { el.removeAttribute("id"); });
    }
    return c;
  }

  // The card's first line: what kind of thing the link points at, as a link to it.
  function head(kind, label, href) {
    var h = document.createElement("a");
    h.className = "tip-head";
    h.href = href;
    var k = document.createElement("span");
    k.className = "tip-kind";
    k.textContent = kind;
    h.appendChild(k);
    if (label) {
      var b = document.createElement("b");
      b.textContent = label;
      h.appendChild(b);
    }
    tip.appendChild(h);
    return h;
  }

  function body(nodes) {
    var s = document.createElement("span");
    s.className = "tip-body";
    Array.prototype.forEach.call(nodes, function (n) { s.appendChild(copy(n)); });
    tip.appendChild(s);
    return s;
  }

  // A glossary link: the term, then the <dd> that follows its <dt>, links and all.
  function glossary(target, href) {
    var dt = target.closest("dt") || target;
    var dd = dt.nextElementSibling;
    if (!dd || dd.tagName !== "DD") { return null; }
    return function () {
      head("Glossary", dt.textContent.trim(), href);
      body(dd.childNodes);
    };
  }

  // A role link: the role, then its row's cell under the "What they do here" header,
  // found by its header since the table's *Side* column is optional.
  function role(target, href, a) {
    var row = target.closest("tr");
    if (!row) { return null; }
    var heads = row.closest("table").querySelectorAll("thead th");
    for (var i = 0; i < heads.length; i++) {
      if (heads[i].textContent.trim().toLowerCase() === "what they do here" && row.cells[i]) {
        var cell = row.cells[i];
        return function () {
          head("Role", a.textContent.trim(), href);
          body(cell.childNodes);
        };
      }
    }
    return null;
  }

  // A citation: the entry's paragraph without its own numeral, each outbound link live
  // under its own title, followed by its host and path, so the card says where it leads.
  function reference(target, n, href) {
    var p = target.closest("p");
    if (!p) { return null; }
    return function () {
      head("Source " + n, "", href);
      var nodes = Array.prototype.filter.call(p.childNodes, function (node) {
        return !(node === target || (node.nodeType === 1 && node.contains(target)));
      });
      var s = body(nodes);
      // An entry that lists two addresses for one page reduces to one host twice; say it once.
      var seen = {};
      Array.prototype.forEach.call(s.querySelectorAll('a[href^="http"]'), function (a) {
        var host = a.hostname.replace(/^www\./, "");
        if (seen[host]) {
          var prev = a.previousSibling;
          if (prev && prev.nodeType === 3 && !prev.textContent.trim()) { prev.remove(); }
          a.remove();
        } else {
          seen[host] = true;
          var where = document.createElement("span");
          where.className = "tip-host";
          where.textContent = host + a.pathname.replace(/\/$/, "");
          a.after(where);
        }
      });
    };
  }

  // A place in the document: a numbered heading shows its label, its title, and the first
  // sentence of the paragraph after it; a figure or table shows its caption.
  function place(target, href) {
    if (/^H[1-6]$/.test(target.tagName)) {
      var n = target.querySelector(".n");
      var label = n ? n.textContent.trim() : "Section";
      if (/^[\d.]+$/.test(label)) { label = "Section " + label; }
      var title = target.textContent.replace(n ? n.textContent : "", "").replace(/\s+/g, " ").trim();
      var p = target.nextElementSibling;
      while (p && p.tagName !== "P" && !/^H[1-6]$/.test(p.tagName)) { p = p.nextElementSibling; }
      return function () {
        head(label, title, href);
        if (p && p.tagName === "P") {
          var text = p.textContent.replace(/\s+/g, " ").trim();
          var m = text.match(/^.{40,}?[.!?](?=\s+[A-Z(\[`"]|$)/);
          var s = document.createElement("span");
          s.className = "tip-body";
          s.textContent = m ? m[0] : text.slice(0, 280) + (text.length > 280 ? "…" : "");
          tip.appendChild(s);
        }
      };
    }
    var cap = target.querySelector("figcaption, caption");
    if (!cap) { return null; }
    return function () {
      var s = body(cap.childNodes);
      // The caption opens with its own label ("Figure 3"); it becomes the card's first line.
      var lbl = s.querySelector(".lbl, strong, b");
      var h = head(lbl ? lbl.textContent.trim() : "Figure", "", href);
      if (lbl) {
        var after = lbl.nextSibling;
        lbl.remove();
        if (after && after.nodeType === 3) { after.textContent = after.textContent.replace(/^\s*[—–-]\s*/, ""); }
      }
      tip.insertBefore(h, s);
    };
  }

  // Every in-page link is a candidate: a[href^="#g-"], a[href^="#r-"], a[href^="#src-"],
  // and a link to any heading, figure, or table.
  var links = document.querySelectorAll('a[href^="#"]');
  Array.prototype.forEach.call(links, function (a) {
    if (a.closest("nav, .rail, .tip")) { return; }
    var href = a.getAttribute("href");
    var id = decodeURIComponent(href.slice(1));
    var target = id && document.getElementById(id);
    if (!target) { return; }
    var render;
    var m = id.match(/^src-(\d+)$/);
    if (m) {
      if (a.closest(".sources")) { return; }
      render = reference(target, m[1], href);
    } else if (id.indexOf("g-") === 0) {
      if (a.closest(".gloss, dl")) { return; }
      render = glossary(target, href);
    } else if (id.indexOf("r-") === 0) {
      if (a.closest("table") && a.closest("table") === target.closest("table")) { return; }
      render = role(target, href, a);
    } else {
      render = place(target, href);
    }
    if (!render) { return; }
    // The browser's own tooltip would fire beside the card, from a title attribute on an HTML
    // link or a <title> child on an SVG one; either way its text moves to aria-label.
    if (a.title) { a.setAttribute("aria-label", a.title); a.removeAttribute("title"); }
    var drawn = a.querySelector(":scope > title");
    if (drawn) { a.setAttribute("aria-label", drawn.textContent); a.removeChild(drawn); }
    attach(a, render);
  });
})();
