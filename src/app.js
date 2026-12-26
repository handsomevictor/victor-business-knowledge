/* 浏览器端的脚本：换颜色，看来源，表格的排序和筛选，搜索。没有 JavaScript 时，正文和来源仍然可以读。 */
(function () {
  "use strict";
  const $ = (q, r = document) => Array.from(r.querySelectorAll(q)), root = document.documentElement;
  document.getElementById("theme").addEventListener("click", () => {
    const t = root.dataset.theme === "dark" ? "light" : "dark"; root.dataset.theme = t;
    try { localStorage.setItem("theme", t); } catch (e) { /* 不能保存时只影响这一次 */ }
  });

  /* 点击数字或“来源”：显示页尾来源清单里对应的一条 */
  const box = document.getElementById("cite-box"), inner = box.querySelector(".cite-body");
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-cite]"); if (!a) return;
    const li = document.getElementById(a.dataset.cite); if (!li) return;
    e.preventDefault(); inner.replaceChildren(...Array.from(li.childNodes, (n) => n.cloneNode(true))); box.showModal(); box.scrollTop = 0; /* 浏览器会记住上一次的位置，所以每次从开头显示 */
  });
  document.getElementById("cite-close").addEventListener("click", () => box.close());
  box.addEventListener("click", (e) => { if (e.target === box) box.close(); });

  /* 表格：点击表头排序，输入文字筛选 */
  $(".data-table").forEach((w) => {
    const tb = w.querySelector("tbody"), heads = $("th", w);
    if (tb.rows.length > 1) heads.forEach((th, i) => {
      if (th.textContent === "来源") return;
      const b = document.createElement("button"); b.type = "button"; b.append(...th.childNodes); th.append(b);
      b.addEventListener("click", () => {
        const down = th.getAttribute("aria-sort") === "ascending"; heads.forEach((h) => h.removeAttribute("aria-sort")); th.setAttribute("aria-sort", down ? "descending" : "ascending");
        const key = (r) => { const c = r.cells[i]; return c.dataset.v ?? c.textContent.trim(); };
        const cmp = (x, y) => { const a = key(x), c = key(y), n = Number(a), m = Number(c); return a !== "" && c !== "" && !isNaN(n) && !isNaN(m) ? n - m : a.localeCompare(c, "zh-CN"); };
        tb.append(...Array.from(tb.rows).sort((x, y) => (down ? -cmp(x, y) : cmp(x, y))));
      });
    });
    const f = w.querySelector(".filter");
    const note = (text) => { const p = document.createElement("p"); p.className = "table-note"; p.textContent = text; p.hidden = true; return p; };
    if (f) {
      const none = note("没有找到。可以换一个写法。"); none.setAttribute("role", "status"); w.append(none);
      f.addEventListener("input", () => { const q = f.value.trim().toLowerCase(); Array.from(tb.rows).forEach((r) => { r.hidden = !r.textContent.toLowerCase().includes(q); }); none.hidden = Array.from(tb.rows).some((r) => !r.hidden); });
    }
    /* 表比屏幕宽时，告诉读者可以左右滑动 */
    const wrap = w.querySelector(".table-wrap"), wide = note("左右滑动可以看到全部的列。"); wrap.before(wide);
    new ResizeObserver(() => { wide.hidden = wrap.scrollWidth <= wrap.clientWidth + 1; }).observe(wrap);
  });

  /* 图表的提示框：鼠标移到标记上，或者用键盘选中标记时显示 */
  const tip = document.createElement("div"); tip.id = "tip"; tip.hidden = true; tip.append(document.createElement("b"), document.createElement("span")); document.body.append(tip);
  const showTip = (m, x, y) => {
    tip.firstChild.textContent = m.dataset.tip; tip.lastChild.textContent = m.dataset.tipLabel; tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight; tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x - w / 2))}px`; tip.style.top = `${y - h - 14 < 60 ? y + 18 : y - h - 14}px`;
  };
  document.addEventListener("pointermove", (e) => { const m = e.pointerType === "mouse" && e.target.closest?.("[data-tip]"); if (m) showTip(m, e.clientX, e.clientY); else tip.hidden = true; });
  document.addEventListener("focusin", (e) => { const m = e.target.closest("[data-tip]"); if (m && m.matches(":focus-visible")) { const r = m.getBoundingClientRect(); showTip(m, r.left + r.width / 2, r.top); } else tip.hidden = true; });
  addEventListener("scroll", () => { tip.hidden = true; }, { passive: true });

  /* 几个面板，一次显示一个 */
  $(".tabs").forEach((t) => {
    const panels = $(":scope > .panel", t), row = document.createElement("div"); row.className = "tab-row"; row.setAttribute("role", "group"); row.setAttribute("aria-label", t.dataset.tabs);
    const pick = (k) => { panels.forEach((p, i) => { p.hidden = i !== k; }); Array.from(row.children, (b, i) => b.setAttribute("aria-pressed", i === k)); };
    panels.forEach((p, i) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.textContent = p.dataset.title; b.addEventListener("click", () => pick(i)); row.append(b); });
    t.prepend(row); t.classList.add("js"); pick(0);
  });

  /* 价值链图：移到一个公司上，它在其他环节里的名称也变亮 */
  $(".chain").forEach((c) => {
    const all = $("[data-ent]", c), lit = (id) => all.forEach((x) => x.classList.toggle("lit", !!id && x.dataset.ent === id)), at = (e) => lit(e.target.closest("[data-ent].multi")?.dataset.ent);
    c.addEventListener("pointerover", at); c.addEventListener("focusin", at); c.addEventListener("pointerleave", () => lit()); c.addEventListener("focusout", () => lit());
  });

  /* 关系图：宽的屏幕上两边都有，窄的屏幕上全部在右边 */
  const NS = "http://www.w3.org/2000/svg", el = (n, at, text) => { const e = document.createElementNS(NS, n); for (const k in at) e.setAttribute(k, at[k]); if (text) e.textContent = text; return e; };
  const KIND = { own: "所有权", chain: "上游和下游", peer: "同一个环节" };
  /* 中间的名称太长时分成几行。先量出文字的宽度 */
  const pen = document.createElement("canvas").getContext("2d");
  function wrapName(name, max, most) {
    pen.font = `650 15px ${getComputedStyle(document.body).fontFamily}`; const wide = (t) => pen.measureText(t).width * 1.04, lines = []; max = Math.min(most, Math.max(max, ...name.split(" ").map(wide)));
    for (const word of name.split(" ")) { const last = lines.at(-1); if (last && wide(`${last} ${word}`) <= max) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word); }
    return { lines, w: Math.min(max, Math.max(...lines.map(wide))), over: lines.map((t) => wide(t) > max) };
  }
  function ego(fig) {
    const { self, groups } = JSON.parse(fig.dataset.ego), body = fig.querySelector(".ego-body"), W = Math.max(320, body.clientWidth), narrow = W < 720, step = 25, off = fig.off ?? (fig.off = new Set());
    const live = groups.filter((g) => !off.has(g.kind)), sides = narrow ? [[], live] : [live.filter((g) => g.side === "in"), live.filter((g) => g.side === "out")];
    const size = (l) => l.reduce((a, g) => a + (g.nodes.length + 1) * step + 12, 0), H = Math.max(size(sides[0]), size(sides[1]), 120) + 20;
    const name = wrapName(self, narrow ? 92 : Math.min(240, W * 0.24), narrow ? 140 : 240), boxW = name.w + 24, boxH = 21 + name.lines.length * 19, one = !narrow && !sides[0].length, cx = narrow ? boxW / 2 + 2 : one ? W * 0.28 : W / 2, cy = H / 2, svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "group", "aria-label": `${self} 的关系图` });
    sides.forEach((list, right) => {
      let y = (H - size(list)) / 2 + step; const x = narrow ? boxW + 62 : one ? W * 0.52 : right ? W * 0.72 : W * 0.28, dir = right ? 1 : -1, anchor = right ? "start" : "end";
      for (const g of list) {
        svg.append(el("text", { x: x + dir * 12, y: y + 1, class: "g-title", "text-anchor": anchor }, g.title)); y += step;
        for (const n of g.nodes) {
          const x0 = cx + dir * (boxW / 2), mid = (x0 + x) / 2; svg.append(el("path", { class: g.kind, d: `M${x0} ${cy}C${mid} ${cy} ${mid} ${y - 4} ${x} ${y - 4}` }));
          const a = n.h ? el("a", { href: n.h }) : el("g", {}); a.classList.add("node"); a.append(el("circle", { class: g.kind, cx: x, cy: y - 4, r: 4.5 }), el("text", { x: x + dir * 12, y: y + 1, "text-anchor": anchor }, n.t)); svg.append(a); y += step;
        }
        y += 12;
      }
    });
    svg.append(el("rect", { class: "me", x: cx - boxW / 2, y: cy - boxH / 2, width: boxW, height: boxH, rx: 9 }));
    name.lines.forEach((t, i) => svg.append(el("text", { x: cx, y: cy + 5 + (i - (name.lines.length - 1) / 2) * 19, class: "me-t", "text-anchor": "middle", ...(name.over[i] ? { textLength: name.w, lengthAdjust: "spacingAndGlyphs" } : {}) }, t)));
    const row = document.createElement("div"); row.className = "tab-row"; const kinds = [...new Set(groups.map((g) => g.kind))];
    if (kinds.length > 1) kinds.forEach((k) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.textContent = KIND[k]; b.setAttribute("aria-pressed", !off.has(k)); b.addEventListener("click", () => { if (off.has(k)) off.delete(k); else off.add(k); ego(fig); fig.querySelectorAll(".tab-row button")[kinds.indexOf(k)].focus(); }); row.append(b); });
    const lg = document.createElement("p"); lg.className = "legend"; kinds.forEach((k) => { const s = document.createElement("span"); s.className = `key ${k}`; const li = document.createElement("span"); li.className = "li"; li.append(s, KIND[k]); lg.append(li); });
    body.replaceChildren(row, lg, svg); fig.w = W;
    // 名称超出图的宽度时，分成两行
    svg.querySelectorAll(".node text").forEach((t) => {
      const x = +t.getAttribute("x"), room = (t.getAttribute("text-anchor") === "end" ? x : W - x) - 4, words = t.textContent.split(" ");
      if (t.getComputedTextLength() <= room) return;
      if (words.length < 2) { t.setAttribute("textLength", room); t.setAttribute("lengthAdjust", "spacingAndGlyphs"); return; }
      const last = words.pop(); t.replaceChildren(el("tspan", { x, dy: -6 }, words.join(" ")), el("tspan", { x, dy: 14 }, last));
    });
  }
  $("[data-ego]").forEach((f) => { ego(f); new ResizeObserver(() => { if (Math.abs(f.querySelector(".ego-body").clientWidth - f.w) > 20) ego(f); }).observe(f); });

  /* 搜索：名字开头相同的排在前面 */
  const q = document.getElementById("q");
  if (q && window.SEARCH_INDEX) {
    const hits = document.getElementById("hits"), norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\s.&'’-]+/g, "");
    const rows = window.SEARCH_INDEX.map((r) => ({ r, k: [r[0], r[1], ...r[2]].filter(Boolean).map(norm) }));
    q.addEventListener("input", () => {
      const s = norm(q.value); hits.replaceChildren(); if (!s) return;
      const found = rows.map((x) => ({ r: x.r, w: Math.min(...x.k.map((t) => (t === s ? 0 : t.startsWith(s) ? 1 : t.includes(s) ? 2 : 9))) })).filter((x) => x.w < 9).sort((a, b) => a.w - b.w || a.r[0].localeCompare(b.r[0])).slice(0, 20);
      for (const { r } of found) {
        const li = document.createElement("li"), a = document.createElement("a"), k = document.createElement("span");
        a.href = r[4]; a.textContent = r[1] ? `${r[0]} ${r[1]}` : r[0]; k.className = "k"; k.textContent = r[3]; a.append(k); li.append(a); hits.append(li);
      }
      if (!found.length) { const li = document.createElement("li"); li.className = "none muted"; li.textContent = "没有找到。可以换一个写法，或者只输入名字的一部分。"; hits.append(li); }
    });
  }
})();
