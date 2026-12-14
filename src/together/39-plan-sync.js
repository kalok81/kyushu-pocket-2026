  // ---- Day plans: saving without overwriting a companion's changes ----
  // planDays/{day} holds the whole day, so two people changing one day (or someone offline) would replace each other's
  // work. A change is kept on the phone (localStorage, so it survives closing the page offline) with the day as it was
  // before it, then written in a transaction that merges it with what is on the server now: only the parts changed here
  // are replaced. When both changed the stops of the same 方案, the companion's stay and ours become a new 方案.
  const PLAN_FIELDS = ["stops", "label", "hotel", "variants", "mainName"],
    MAX_VARIANTS = 8;
  // Plain copy with only the day's own fields (undefined values dropped), or null for no document
  const dayCore = (d) => (d ? JSON.parse(JSON.stringify(Object.fromEntries(PLAN_FIELDS.filter((k) => d[k] != null).map((k) => [k, d[k]])))) : null);
  // Firestore returns map keys in its own order: compare with the keys sorted
  const canon = (v) =>
    Array.isArray(v)
      ? `[${v.map(canon).join()}]`
      : v && typeof v === "object"
        ? `{${Object.keys(v).sort().map((k) => `${k}:${canon(v[k])}`).join()}}`
        : JSON.stringify(v ?? null);
  const sameValue = (a, b) => canon(a) === canon(b);
  // Stops compared by what people change: a stop linked to a place or hotel is saved with a fresh copy of its name and
  // address, and older days lack the fields that are empty, which are no changes.
  const LINK_COPY = ["title", "area", "detail", "target", "ref", "lat", "lng"],
    stopsText = (list) =>
      canon((list || []).map((s) => Object.fromEntries(Object.entries(s).filter(([k, v]) => v !== "" && v != null && v !== false && !((s.placeId || s.hotelId) && LINK_COPY.includes(k)))))),
    sameStops = (a, b) => stopsText(a) === stopsText(b);
  // base: the day before our change; mine: after it; server: now. Returns the day to write (null = no document), the
  // names of 方案 added for conflicts (kept) and of those that no longer fit (lost); cleared: a clearing not done.
  function mergeDay(base, mine, server, who, newId) {
    if (sameValue(base, server) || sameValue(mine, server)) return { doc: mine, kept: [], lost: [], cleared: false };
    if (!mine) return { doc: server, kept: [], lost: [], cleared: !!server };
    if (!server) return { doc: mine, kept: [], lost: [], cleared: false };
    const b = base || {},
      extra = [],
      pick = (k) => (sameValue(b[k], mine[k]) ? server[k] : mine[k]),
      // one 方案 changed on both sides: theirs stays, ours is added
      slot = (o, m, s) => {
        const mineNew = !sameStops(o?.stops, m.stops),
          both = mineNew && !sameStops(o?.stops, s.stops) && !sameStops(m.stops, s.stops);
        if (both) extra.push({ id: `${newId}${extra.length}`, name: `${String(m.name || "方案").slice(0, 16)}（${String(who).slice(0, 6)}的改動）`, stops: m.stops || [] });
        return { ...s, stops: both || !mineNew ? s.stops : m.stops, name: both || m.name === o?.name ? s.name : m.name };
      };
    const main = slot({ name: b.mainName, stops: b.stops || [] }, { name: mine.mainName, stops: mine.stops || [] }, { name: server.mainName, stops: server.stops || [] });
    const of = (d, id) => (d.variants || []).find((v) => v.id === id),
      ids = [...new Set([...(server.variants || []), ...(mine.variants || [])].map((v) => v.id))],
      variants = ids
        .map((id) => {
          const o = of(b, id),
            m = of(mine, id),
            s = of(server, id);
          if (m && s) return slot(o, m, s);
          // deleted on one side: gone, unless the other side changed it meanwhile
          const left = m || s;
          return o && o.name === left.name && sameStops(o.stops, left.stops) ? null : left;
        })
        .filter(Boolean);
    const all = [...variants, ...extra],
      fits = all.slice(0, MAX_VARIANTS),
      doc = { stops: main.stops, label: pick("label"), hotel: pick("hotel"), variants: fits, mainName: main.name || (fits.length ? "方案 1" : undefined) };
    return {
      doc: dayCore(doc),
      kept: extra.filter((v) => fits.includes(v)).map((v) => v.name),
      lost: all.slice(MAX_VARIANTS).map((v) => v.name),
      cleared: false,
    };
  }
  // day → { base, mine }: changes not on the server yet
  let planPending = {},
    planTimer = 0;
  const planBusy = new Set(),
    planKey = () => `pocket-plan:${state.user?.uid}:${tripId}`,
    planWaiting = () => Object.keys(planPending).length,
    serverDay = (day) => dayCore(state.planDays.find((d) => Number(d.id) === Number(day)));
  function keepPlanPending() {
    try {
      planWaiting() ? localStorage.setItem(planKey(), JSON.stringify(planPending)) : localStorage.removeItem(planKey());
    } catch {
      if (!navigator.onLine) toast("這部手機未能保存離線改動，上網前請不要關閉網頁。");
    }
  }
  // Changes left from an earlier visit, sent once the day plans have loaded
  function loadPlanPending() {
    try {
      planPending = JSON.parse(localStorage.getItem(planKey()) || "{}") || {};
    } catch {
      planPending = {};
    }
  }
  function dropPlanPending() {
    planPending = {};
    clearTimeout(planTimer);
    try {
      localStorage.removeItem(planKey());
    } catch {}
  }
  // The days to show: the server's, with our unsent changes on top
  const planMap = () => {
    const out = Object.fromEntries(state.planDays.map((d) => [Number(d.id), d]));
    for (const [day, p] of Object.entries(planPending)) p.mine ? (out[day] = p.mine) : delete out[day];
    return out;
  };
  const showPlans = () => started && T().applyPlanEdits(planMap());
  // change: the fields that change, or null to clear the day
  function editPlanDay(day, change) {
    const p = planPending[day],
      base = p ? p.base : serverDay(day),
      now = p ? p.mine : base;
    planPending = { ...planPending, [day]: { base, mine: change && dayCore({ stops: [], ...now, ...change }) } };
    keepPlanPending();
    showPlans();
    sendPlanDay(day);
  }
  const GIVE_UP = ["permission-denied", "invalid-argument", "not-found"];
  async function sendPlanDay(day) {
    if (planBusy.has(String(day))) return;
    planBusy.add(String(day));
    const { fs, db } = fb,
      ref = tdoc("planDays", day);
    try {
      while (planPending[day] && navigator.onLine && state.user) {
        const sent = planPending[day],
          stamp = { by: state.user.uid, byName: String(me().name).slice(0, 40), at: Date.now() };
        let out;
        await fs.runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          out = mergeDay(sent.base, sent.mine, snap.exists() ? dayCore(snap.data()) : null, stamp.byName, Date.now().toString(36));
          out.doc ? tx.set(ref, { ...out.doc, ...stamp }) : tx.delete(ref);
        });
        // until the listener brings it, this is the server's day
        state.planDays = [...state.planDays.filter((d) => Number(d.id) !== Number(day)), ...(out.doc ? [{ ...out.doc, ...stamp, id: String(day) }] : [])];
        const next = planPending[day];
        if (!next) break; // signed out meanwhile
        if (next === sent) {
          const { [day]: _sent, ...rest } = planPending;
          planPending = rest;
        } else planPending = { ...planPending, [day]: { base: sent.mine, mine: next.mine } };
        keepPlanPending();
        if (!sameValue(out.doc, sent.mine)) showPlans();
        if (out.lost.length) toast(`D${day} 的方案已滿，未能保留：${out.lost.join("、")}`);
        else if (out.kept.length) toast(`旅伴同時改了 D${day}，你的改動已另存為「${out.kept.join("、")}」`);
        else if (out.cleared) toast(`旅伴剛剛改了 D${day}，所以沒有清空`);
        refresh();
      }
    } catch (e) {
      console.error("plan", e);
      if (GIVE_UP.includes(e?.code)) {
        const { [day]: _bad, ...rest } = planPending;
        planPending = rest;
        keepPlanPending();
        showPlans();
        toast("未能儲存行程，請再試。");
      } else {
        clearTimeout(planTimer);
        planTimer = setTimeout(sendPlans, 15000);
      }
    } finally {
      planBusy.delete(String(day));
    }
  }
  const sendPlans = () => Promise.all(Object.keys(planPending).map(sendPlanDay));
  addEventListener("online", () => fb && state.status === "ready" && sendPlans());
