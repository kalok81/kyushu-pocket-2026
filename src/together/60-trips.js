  // ---- 我的旅程 (trips): switch, create, copy, edit and invite companions ----
  // 我的旅程: switch trips, create one, edit the current trip, invite or remove companions (all through manageTrip).

  const currencyOptions = (sel) =>
    Object.entries(CURRENCY_NAMES)
      .map(([k, v]) => `<option value="${k}"${k === sel ? " selected" : ""}>${v} ${k}</option>`)
      .join("");
  function tripForm(t) {
    const v = (k) => esc(t?.[k] ?? "");
    return `<form class="tg-form" data-trip-form="${t ? "update" : "create"}"><label>旅程名稱<input name="name" required maxlength="60" placeholder="例如：2027 首爾" value="${v("name")}"></label><label>目的地<input name="destination" required maxlength="80" placeholder="例如：韓國首爾" value="${v("destination")}"></label><div class="tg-row"><label>開始日期<input name="startDate" type="date" required value="${v("startDate")}"></label><label>結束日期<input name="endDate" type="date" required value="${v("endDate")}"></label></div><div class="tg-row"><label>當地貨幣<select name="currency">${currencyOptions(t?.currency || "JPY")}</select></label><label>你們的貨幣<select name="homeCurrency">${currencyOptions(t?.homeCurrency || "HKD")}</select></label></div>${Kit.btn(t ? "儲存旅程資料" : "建立旅程", { type: "submit", variant: "primary", cls: "btn-block" })}<p class="note" data-trip-msg></p></form>`;
  }
  const myEmail = () => String(state.user?.email || "").toLowerCase();
  function memberLabel(email) {
    const id = email.endsWith("@" + ACCOUNT_DOMAIN) ? email.split("@")[0] : email,
      prof = state.members.find((m) => String(m.email || "").toLowerCase() === email);
    return prof?.name && prof.name !== id ? `${prof.name}（${id}）` : id;
  }
  function tripsPage() {
    const t = state.meta;
    if (!["ready", "notrip"].includes(state.status) || (t && !started))
      return { sig: "wait", shell: Kit.loading("正在連接…") };
    const members = (t?.members || [])
      .map(
        (e) =>
          `<div class="list-row pp-row"><div><b>${esc(memberLabel(e))}</b>${e === myEmail() ? "<small>你</small>" : ""}</div>${e !== myEmail() ? `${Kit.btn("移除", { size: "sm", attrs: { "data-trip-remove": e } })}` : ""}</div>`,
      )
      .join("");
    const trips =
      (state.trips || [])
        .map(
          (x) =>
            `<div class="list-row pp-row"><div><b>${esc(x.name)}</b><small>${esc([x.destination, x.startDate && Kit.dateRange(x.startDate, x.endDate, { year: true })].filter(Boolean).join(" · "))}</small></div>${x.id === tripId ? Kit.badge("目前") : Kit.btn("開啟", { variant: "secondary", size: "sm", attrs: { "data-trip-open": x.id } })}</div>`,
        )
        .join("") || '<p class="note">還沒有旅程。</p>';
    return {
      sig: ["trips", tripId || "", state.status].join("|"),
      shell: `${t ? `<section class="panel trip-panel"><div class="eyebrow">目前旅程</div><h2>${esc(t.name)}</h2><p class="note">${esc([t.destination, t.startDate && Kit.dateRange(t.startDate, t.endDate, { year: true }), CURRENCY_NAMES[t.currency] || t.currency].filter(Boolean).join(" · "))}</p>${Kit.fold(`${icon("edit")} 修改旅程資料`, tripForm(t))}${copyForm(t)}</section><section class="panel trip-panel"><h3>旅伴</h3><div class="list pp-list" data-tg-live="members"></div><details class="fold"><summary>${icon("plus")} 邀請旅伴</summary><form class="tg-form" data-trip-invite><div class="radio-row" role="radiogroup" aria-label="帳戶類型"><label class="tg-check"><input type="radio" name="kind" value="account" checked> 建立帳號 ID</label><label class="tg-check"><input type="radio" name="kind" value="google"> Google 帳戶</label></div><div class="tg-row"><label>帳號 ID 或 Gmail<input name="who" required maxlength="80" autocapitalize="none" spellcheck="false" placeholder="例如：amy 或 amy@gmail.com"></label><label>顯示名稱（帳號 ID 用）<input name="name" maxlength="40"></label></div>${Kit.btn("邀請", { type: "submit", variant: "primary", cls: "btn-block" })}<p class="note" data-trip-msg></p></form></details></section>` : ""}<section class="panel trip-panel"><h3>我的旅程</h3><div class="list pp-list" data-tg-live="trips"></div></section><section class="panel trip-panel"><details${t ? "" : " open"}><summary>${icon("plus")} 建立新旅程</summary>${tripForm(null)}</details></section><section class="panel trip-panel">${importForm()}</section>`,
      live: { members, trips },
    };
  }
  // Copy the current trip as a new one (only you as companion): places, day plans (days that fit), checklist and shopping list.
  function copyForm(t) {
    return `<details class="fold"><summary>${icon("copy")} 複製為新旅程</summary><form class="tg-form" data-trip-copy><label>新旅程名稱<input name="name" required maxlength="60" value="${esc((t.name + "（複本）").slice(0, 60))}"></label><div class="tg-row"><label>開始日期<input name="startDate" type="date" required value="${esc(t.startDate || "")}"></label><label>結束日期<input name="endDate" type="date" required value="${esc(t.endDate || "")}"></label></div><fieldset><legend>一併複製</legend>${[
      ["places", "探索地點"],
      ["planDays", "每日行程"],
      ["checklist", "清單（不包括已剔選）"],
      ["shopping", "購物（全部改為未買）"],
    ]
      .map(([k, v]) => `<label class="tg-check"><input type="checkbox" name="copy" value="${k}" checked> ${v}</label>`)
      .join(
        "",
      )}</fieldset><p class="note">新旅程只有你一位旅伴；筆記、開支、住宿、機票及收藏不會複製。</p>${Kit.btn("建立複本", { type: "submit", variant: "primary", cls: "btn-block" })}<p class="note" data-trip-msg></p></form></details>`;
  }
  async function copyTrip(newId, what, days) {
    const { fs, db } = fb,
      u = state.user,
      stamp = () => ({ by: u.uid, byName: me().name, at: Date.now(), createdAt: fs.serverTimestamp() });
    const strip = ({ id, pending, by, byName, at, createdAt, ...d }) => d,
      col = (n) => fs.collection(db, "trips", newId, n),
      ref = (n, id) => fs.doc(db, "trips", newId, n, String(id));
    const jobs = [];
    if (what.includes("places"))
      for (const p of state.places) jobs.push(fs.setDoc(ref("places", p.id), { ...strip(p), ...stamp() }));
    if (what.includes("planDays"))
      for (const [id, d] of Object.entries(planMap()))
        if (Number(id) <= days) {
          const { stops, label, variants, mainName } = d;
          jobs.push(
            fs.setDoc(ref("planDays", id), {
              stops: stops || [],
              ...(label ? { label } : {}),
              // the day's other 方案 come along
              ...(variants?.length ? { variants, mainName: mainName || "方案 1" } : {}),
              by: u.uid,
              byName: me().name,
              at: Date.now(),
            }),
          );
        }
    if (what.includes("checklist"))
      for (const c of state.checklist)
        jobs.push(fs.addDoc(col("checklist"), { text: c.text, group: c.group, doneBy: [], ...stamp() }));
    if (what.includes("shopping"))
      for (const s of state.shopping)
        jobs.push(fs.addDoc(col("shopping"), { ...strip(s), bought: false, boughtBy: null, boughtAt: null, ...stamp() }));
    const r = await Promise.allSettled(jobs);
    return r.filter((x) => x.status === "rejected").length;
  }

  // Import a whole trip from a JSON file (or pasted JSON): the trip, places, day plans, hotels, flights, events,
  // notes, checklist and shopping list are created in one go. The file stays on this device; only the imported
  // items are saved to the new trip, which only you can see until you invite companions.
  function importForm() {
    return `<details class="fold"><summary>${icon("download")} 匯入旅程（JSON）</summary><form class="tg-form" data-trip-import><label>選擇 JSON 檔案<input name="file" type="file" accept=".json,application/json"></label><label>或貼上 JSON<textarea name="json" rows="4" placeholder='{"format":"pocket-trip","trip":{…}}'></textarea></label><div class="radio-row" role="radiogroup" aria-label="匯入方式"><label class="tg-check"><input type="radio" name="mode" value="create" checked> 建立新旅程</label><label class="tg-check"><input type="radio" name="mode" value="merge"> 加入目前旅程</label></div><p class="note">建立新旅程會連同地點、每日行程、住宿、機票、活動、筆記、清單及購物清單一併匯入，新旅程只有你一位旅伴。加入目前旅程會新增檔案入面嘅地點同其他項目，並覆寫檔案入面嗰幾日嘅每日行程；現有資料唔會被刪除。</p>${Kit.btn("匯入", { type: "submit", variant: "primary", cls: "btn-block" })}<p class="note" data-trip-msg></p></form></details>`;
  }
  const IMP_CATS = ["餐廳", "景點", "商店", "交通", "手信"];
  const impText = (v, max) => String(v ?? "").trim().slice(0, max);
  const impUrl = (v) => (/^https?:\/\//i.test(String(v || "").trim()) ? String(v).trim().slice(0, 500) : "");
  const impNum = (v) => (Number.isFinite(Number(v)) && v !== "" && v != null ? Number(v) : null);
  const impList = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  // Check the file's shape before creating anything; returns the trip fields for manageTrip.
  function importCheck(d) {
    if (!d || typeof d !== "object" || d.format !== "pocket-trip") throw new Error("這不是口袋旅伴的旅程 JSON（format 要是 pocket-trip）。");
    const t = d.trip || {};
    const fields = {
      name: impText(t.name, 60),
      destination: impText(t.destination, 80),
      startDate: impText(t.startDate, 10),
      endDate: impText(t.endDate, 10),
      currency: impText(t.currency || "JPY", 3),
      homeCurrency: impText(t.homeCurrency || "HKD", 3),
    };
    if (!fields.name || !fields.destination || !/^\d{4}-\d{2}-\d{2}$/.test(fields.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(fields.endDate) || fields.endDate < fields.startDate)
      throw new Error("JSON 內的旅程名稱、目的地或日期不正確。");
    return fields;
  }
  async function importTrip(newId, d) {
    const { fs, db } = fb,
      u = state.user,
      stamp = () => ({ by: u.uid, byName: String(me().name).slice(0, 40), at: Date.now(), createdAt: fs.serverTimestamp() }),
      col = (n) => fs.collection(db, "trips", newId, n),
      jobs = [],
      placeIds = {},
      hotelIds = {};
    for (const p of impList(d.places, 200)) {
      if (!impText(p?.name, 80)) continue;
      const ref = fs.doc(col("places")),
        cats = impList(p.cats, 4).filter((c) => IMP_CATS.includes(c)),
        lat = impNum(p.lat),
        lng = impNum(p.lng);
      if (p.key) placeIds[String(p.key)] = "u_" + ref.id;
      jobs.push(
        fs.setDoc(ref, {
          base: null,
          fields: [
            impText(p.region, 60) || impText(d.trip.destination, 60),
            impText(p.name, 80),
            impText(p.type, 40),
            impText(p.address, 200),
            impText(p.feature, 1000),
            impText(p.hours, 1000),
            cats[0] || "",
            "匯入",
            "",
            new Date().toISOString().slice(0, 10) + "｜匯入",
            impText(p.links, 500),
            impText(p.note, 500),
          ],
          cats,
          lat,
          lng,
          points: lat != null && lng != null ? [{ lat, lng, label: "" }] : [],
          mapsUrl: impUrl(p.mapsUrl),
          photo: null,
          photoBy: "",
          deleted: false,
          ...stamp(),
        }),
      );
    }
    for (const h of impList(d.hotels, 50)) {
      if (!impText(h?.name, 100)) continue;
      const ref = fs.doc(col("hotels"));
      if (h.key) hotelIds[String(h.key)] = ref.id;
      jobs.push(
        fs.setDoc(ref, {
          name: impText(h.name, 100),
          address: impText(h.address, 200),
          checkIn: impText(h.checkIn, 10),
          checkOut: impText(h.checkOut, 10),
          mapsUrl: impUrl(h.mapsUrl),
          lat: impNum(h.lat),
          lng: impNum(h.lng),
          note: impText(h.note, 500),
          ...stamp(),
        }),
      );
    }
    for (const f of impList(d.flights, 50)) {
      if (!impText(f?.flightNo, 20)) continue;
      jobs.push(
        fs.addDoc(col("flights"), {
          flightNo: impText(f.flightNo, 20),
          airline: impText(f.airline, 60),
          from: impText(f.from, 80),
          to: impText(f.to, 80),
          depart: impText(f.depart, 20),
          arrive: impText(f.arrive, 20),
          note: impText(f.note, 500),
          ...stamp(),
        }),
      );
    }
    for (const ev of impList(d.events, 50)) {
      if (!impText(ev?.title, 100)) continue;
      jobs.push(
        fs.addDoc(col("events"), {
          title: impText(ev.title, 100),
          area: impText(ev.area, 40),
          venue: impText(ev.venue, 120),
          ...(ev.place && placeIds[String(ev.place)] ? { placeId: placeIds[String(ev.place)] } : {}),
          start: impText(ev.start, 10),
          end: impText(ev.end, 10),
          hours: impText(ev.hours, 120),
          time: impText(ev.time, 10),
          fee: impText(ev.fee, 80),
          note: impText(ev.note, 500),
          url: impUrl(ev.url),
          ...stamp(),
        }),
      );
    }
    for (const day of impList(d.planDays, 60)) {
      const n = Number(day?.day);
      if (!Number.isInteger(n) || n < 1 || n > 60) continue;
      const stops = impList(day.stops, 40)
        .filter((s) => impText(s?.title, 80))
        .map((s) => ({
          time: impText(s.time, 30),
          area: impText(s.area, 60),
          title: impText(s.title, 80),
          detail: impText(s.detail, 1000),
          transport: impText(s.transport, 500),
          ref: impUrl(s.ref),
          target: impText(s.target, 200),
          placeId: (s.place && placeIds[String(s.place)]) || impText(s.placeId, 40),
          ...(impText(s.warn, 80) ? { warn: impText(s.warn, 80) } : {}),
          ...(impText(s.note, 500) ? { note: impText(s.note, 500) } : {}),
          ...((s.hotel && hotelIds[String(s.hotel)]) || impText(s.hotelId, 40) ? { hotelId: (s.hotel && hotelIds[String(s.hotel)]) || impText(s.hotelId, 40) } : {}),
          ...(impNum(s.lat) != null && impNum(s.lng) != null ? { lat: impNum(s.lat), lng: impNum(s.lng) } : {}),
        }));
      jobs.push(
        fs.setDoc(fs.doc(db, "trips", newId, "planDays", String(n)), {
          stops,
          ...(impText(day.label, 40) ? { label: impText(day.label, 40) } : {}),
          by: u.uid,
          byName: String(me().name).slice(0, 40),
          at: Date.now(),
        }),
      );
    }
    for (const n of impList(d.notes, 200)) {
      if (!impText(n?.text, 1000)) continue;
      const day = Number(n.day);
      jobs.push(
        fs.addDoc(col("notes"), {
          text: impText(n.text, 1000),
          day: Number.isInteger(day) && day >= 1 && day <= 60 ? day : null,
          placeId: (n.place && placeIds[String(n.place)]) || null,
          placeName: impText(n.placeName, 120) || null,
          url: impUrl(n.url),
          ...stamp(),
        }),
      );
    }
    for (const c of impList(d.checklist, 200)) {
      if (!impText(c?.text, 60)) continue;
      jobs.push(
        fs.addDoc(col("checklist"), {
          text: impText(c.text, 60),
          group: ["pre", "pack", "other"].includes(c.group) ? c.group : "other",
          doneBy: [],
          ...stamp(),
        }),
      );
    }
    for (const s of impList(d.shopping, 200)) {
      if (!impText(s?.name, 80)) continue;
      jobs.push(
        fs.addDoc(col("shopping"), {
          name: impText(s.name, 80),
          qty: impText(s.qty, 30),
          detail: impText(s.detail, 500),
          place: impText(s.place, 1300),
          ...(s.placeKey && placeIds[String(s.placeKey)] ? { placeId: placeIds[String(s.placeKey)] } : {}),
          ...(["drug", "food", "fashion", "home", "stationery", "toys", "electronics", "other"].includes(s.cat) ? { cat: s.cat } : {}),
          price: impNum(s.price) != null && impNum(s.price) >= 0 ? impNum(s.price) : null,
          currency: impText(s.currency || d.trip.currency || "JPY", 3),
          photo: null,
          bought: false,
          boughtBy: null,
          boughtAt: null,
          ...stamp(),
        }),
      );
    }
    const r = await Promise.allSettled(jobs);
    return { total: jobs.length, failed: r.filter((x) => x.status === "rejected").length };
  }
  function renderTrips() {
    return `${header("我的旅程", "切換旅程、建立新旅程及邀請旅伴")}<div id="tripsPage"></div>`;
  }
  async function tripAction(form, data, done) {
    const msg = form.querySelector("[data-trip-msg]"),
      btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    if (msg) msg.textContent = "處理中…";
    try {
      const r = (await (await callable("manageTrip", 45000))(data)).data;
      done(r);
    } catch (e) {
      if (msg)
        msg.textContent =
          fnError(e, "未能完成，請檢查網絡後再試。");
      console.error(e);
    } finally {
      btn.disabled = false;
    }
  }
