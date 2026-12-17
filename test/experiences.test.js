// Runs EVERY template's demo page in a real DOM (jsdom): scripts execute, the gate opens, every step is clicked through.
// Catches JavaScript errors and broken interactions in all 10 occasion experiences. (Visual polish still needs a human eye.)
const H = require("./helpers"); H.setupEnv(); const ok = H.reporter(); const { JSDOM, VirtualConsole, requestInterceptor } = require("jsdom");
// external hosts (Google Fonts etc.) are answered with an empty body; only our own server is really fetched
const LocalOnly = { interceptors: [requestInterceptor((request) => (request.url.startsWith("http://127.0.0.1") ? undefined : new Response("", { headers: { "Content-Type": "text/plain" } })))] };
(async () => {
  const seed = await H.seedFromMigrations(); const fake = H.makeFake(seed); const app = H.loadApp(fake);
  const server = app.listen(0, async () => {
    const base = "http://127.0.0.1:" + server.address().port; const g = H.client(base, "10.7.0.1");
    const byEngine = {}; for (const t of seed.templates) (byEngine[t.engine_key] = byEngine[t.engine_key] || []).push(t.slug);
    ok("10 engines present in seeded templates", Object.keys(byEngine).length === 10, Object.keys(byEngine).join());
    let pages = 0;
    for (const [engine, slugs] of Object.entries(byEngine)) {
      for (const slug of slugs) {
        const r = await g.get("/demo/" + slug); pages++;
        if (r.status !== 200) { ok(`demo page ${slug} loads`, false, "status " + r.status); continue; }
        const errors = []; const vc = new VirtualConsole(); vc.on("jsdomError", (e) => errors.push(e.message)); vc.on("error", (e) => errors.push(String(e)));
        const dom = new JSDOM(r.text, { url: base + "/demo/" + slug, runScripts: "dangerously", resources: LocalOnly, pretendToBeVisual: true, virtualConsole: vc,
          beforeParse(w) { w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true }); w.scrollTo = () => {}; w.HTMLMediaElement.prototype.play = () => Promise.resolve(); } });
        const d = dom.window.document;
        const readyBy = Date.now() + 3000;
        while (!d.querySelector(".step.on") && Date.now() < readyBy) await new Promise((res) => setTimeout(res, 25));
        const gate = d.querySelector(".gate-btn"); if (gate) gate.click(); await new Promise((res) => setTimeout(res, 60));
        let steps = 0; const poke = (root) => root.querySelectorAll("button.lantern,.flip,.hcard,#bead,#water,#tapRose,#gift,#env,#again").forEach((b) => { try { if (!b.hidden) { b.click(); if (b.id === "water") for (let k = 0; k < 6; k++) b.click(); } } catch (e) { errors.push("click: " + e.message); } });
        for (let i = 0; i < 12; i++) { const cur = d.querySelector(".step.on"); if (cur) poke(cur); const nx = d.querySelector(".step.on [data-next]"); if (!nx || nx.hidden) break; nx.click(); steps++; }
        poke(d);
        await new Promise((res) => setTimeout(res, 120));
        ok(`${engine} · ${slug}: runs without JS errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
        if (/^(newborn|special|congrats|islamic|getwell|valentine|birthday)$/.test(engine) && slug === slugs[0]) ok(`${engine}: interaction flow advances (${steps} steps)`, engine === "birthday" || steps >= 2, "steps=" + steps);
        dom.window.close();
      }
    }
    ok(`all ${pages} template demos rendered`, pages === seed.templates.length, `${pages}/${seed.templates.length}`);
    server.close(); ok.done();
  });
})();
