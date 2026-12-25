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
    e.preventDefault(); inner.replaceChildren(...Array.from(li.childNodes, (n) => n.cloneNode(true))); box.showModal();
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
    if (f) f.addEventListener("input", () => { const q = f.value.trim().toLowerCase(); Array.from(tb.rows).forEach((r) => { r.hidden = !r.textContent.toLowerCase().includes(q); }); });
  });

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
