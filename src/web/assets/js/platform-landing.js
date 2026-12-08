window.initializeLanding = async (api, permissions) => {
  const $ = (id) => document.getElementById(id),
    can = permissions.includes("platform.landing.manage");
  if (!permissions.includes("platform.landing.view"))
    throw Error("Permission denied");
  const arDefault = {
    brand: "بيفاتيل",
    title: "كل محادثاتك في منصة واحدة",
    description: "أدر محادثات العملاء والمكالمات والفرق من مكان واحد.",
    cta: "استكشف الباقات",
    featuresTitle: "كل ما يحتاجه فريقك",
    pricingTitle: "اختر باقتك",
    faqTitle: "الأسئلة الشائعة",
    footer: "بيفاتيل · منصة التواصل مع العملاء",
    features: [
      { title: "واتساب", description: "إدارة الرسائل في صندوق وارد مشترك." },
      { title: "المكالمات", description: "ربط نظام الهاتف وإدارة المكالمات." },
    ],
    faqs: [
      {
        question: "ما الباقات المتاحة؟",
        answer: "تظهر الباقات المنشورة وأسعارها الحالية في الموقع.",
      },
    ],
  };
  const specs = {
    brand: ["Brand", 80],
    title: ["Headline", 150],
    description: ["Description", 600],
    cta: ["Button label", 60],
    featuresTitle: ["Section heading", 100],
    pricingTitle: ["Section heading", 100],
    faqTitle: ["Section heading", 100],
    footer: ["Footer content", 300],
  };
  const sections = {
    General: ["brand"],
    Hero: ["title", "description", "cta"],
    Features: ["featuresTitle"],
    Pricing: ["pricingTitle"],
    FAQ: ["faqTitle"],
    Footer: ["footer"],
    SEO: [],
    "Login Page": [],
  };
  let draft,
    dirty = false,
    busy = false,
    tab = "Hero",
    lang = "en",
    plans = [],
    publishedAt = null;
  const locale = () => (lang === "ar" ? draft.ar || arDefault : draft);
  const status = (message, error = false) => {
    $("landingStatus").textContent = message;
    $("landingStatus").className =
      "alert " + (error ? "alert-danger" : "alert-info");
  };
  const sync = () => {
    $("landingSave").disabled = !can || busy || !dirty;
    $("landingPublish").disabled = !can || busy || dirty;
    $("publishConfirm").disabled = !can || busy || dirty;
    $("draftState").textContent = dirty ? "Unsaved changes" : "Saved";
    $("liveState").textContent = publishedAt ? "Published" : "Default content";
    $("draftHint").textContent = dirty
      ? "Save changes before publishing."
      : "Saved draft is ready to publish.";
  };
  const node = (tag, text, cls) => {
    const n = document.createElement(tag);
    n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  function changed() {
    dirty = true;
    sync();
    preview();
  }
  function field(parent, label, value, change, max, type) {
    const wrap = node("label", label, "col-md-6 form-label");
    const el = document.createElement(
      type === "color" || max <= 200 ? "input" : "textarea",
    );
    if (el.tagName === "INPUT") el.type = type || "text";
    else el.rows = 3;
    el.className = "form-control";
    el.maxLength = max;
    el.value = value || "";
    el.disabled = !can;
    el.dir = lang === "ar" ? "rtl" : "auto";
    el.oninput = () => {
      change(el.value);
      changed();
    };
    wrap.append(el);
    parent.append(wrap);
  }
  function preview() {
    const p = $("builderPreview");
    p.replaceChildren();
    const l = locale();
    if (tab === "Hero") {
      p.append(node("small", "Live preview", "text-secondary"));
      const h = node("div", "", "builder-hero mt-2");
      h.dir = lang === "ar" ? "rtl" : "ltr";
      h.append(node("h3", l.title), node("p", l.description));
      const c = node("span", l.cta, "btn btn-light");
      h.append(c);
      p.append(h);
    }
    if (tab === "Pricing") {
      p.append(
        node(
          "p",
          "Published catalog prices are managed in Packages.",
          "text-secondary",
        ),
      );
      const row = node("div", "", "row g-3");
      for (const plan of plans) {
        const col = node("div", "", "col-md-4");
        const card = node("div", "", "builder-preview-card");
        card.append(node("h3", plan.name, "h6"));
        for (const price of plan.prices)
          card.append(
            node(
              "p",
              `${price.amount} ${price.currency} / ${price.billingInterval.toLowerCase()}`,
              "mb-1",
            ),
          );
        col.append(card);
        row.append(col);
      }
      p.append(row);
    }
  }
  function render() {
    const l = locale();
    $("builderTabs").replaceChildren();
    for (const name of Object.keys(sections)) {
      const b = node(
        "button",
        name,
        "nav-link " + (name === tab ? "active" : ""),
      );
      b.type = "button";
      b.setAttribute("aria-pressed", String(name === tab));
      b.onclick = () => {
        tab = name;
        render();
      };
      $("builderTabs").append(b);
    }
    $("sectionTitle").textContent = tab + " settings";
    const fields = $("landingFields"),
      collections = $("landingCollections");
    fields.replaceChildren();
    collections.replaceChildren();
    for (const key of sections[tab])
      field(
        fields,
        ...[specs[key][0], l[key], (v) => (l[key] = v), specs[key][1]],
      );
    if (tab === "General")
      field(
        fields,
        "Accent color",
        draft.accent || "#5145cd",
        (v) => (draft.accent = v),
        7,
        "color",
      );
    if (tab === "Login Page") {
      const settings = draft.login || {};
      const update = (k, v) => {
        draft.login = { ...draft.login, [k]: v };
      };
      for (const [k, label, max] of [
        ["heading", "Login heading", 100],
        ["description", "Login description", 300],
      ]) {
        const key = k + (lang === "ar" ? "Ar" : "");
        field(
          fields,
          label,
          settings[key] || "",
          (v) => {
            if (v.trim()) update(key, v);
            else if (draft.login) delete draft.login[key];
          },
          max,
        );
      }
      const wrap = node("label", "Layout", "col-md-6 form-label");
      const select = document.createElement("select");
      select.className = "form-select";
      for (const v of ["split", "center"]) {
        const o = node("option", v);
        o.value = v;
        select.append(o);
      }
      select.value = settings.layout || "split";
      select.disabled = !can;
      select.onchange = () => {
        update("layout", select.value);
        changed();
      };
      wrap.append(select);
      fields.append(wrap);
      for (const [k, label] of [
        ["showFeatures", "Show features"],
        ["showFooter", "Show footer"],
        ["showPricing", "Show pricing link"],
        ["showLanguage", "Show language switcher"],
      ]) {
        const w = node("label", label, "col-md-6 form-check d-flex gap-2");
        const c = document.createElement("input");
        c.type = "checkbox";
        c.className = "form-check-input";
        c.checked = settings[k] !== false;
        c.disabled = !can;
        c.onchange = () => {
          update(k, c.checked);
          changed();
        };
        w.prepend(c);
        fields.append(w);
      }
    }
    if (tab === "SEO") {
      for (const [key, label, max] of [
        ["seoTitle", "Page title", 150],
        ["seoDescription", "Meta description", 300],
      ]) {
        const k = key + (lang === "ar" ? "Ar" : "");
        field(
          fields,
          label,
          draft[k] || "",
          (v) => {
            if (v.trim()) draft[k] = v;
            else delete draft[k];
          },
          max,
        );
      }
    }
    const key = tab === "Features" ? "features" : tab === "FAQ" ? "faqs" : null;
    if (key) {
      const keys =
          key === "features"
            ? ["title", "description"]
            : ["question", "answer"],
        max = key === "features" ? 12 : 20;
      l[key].forEach((item, i) => {
        const card = node("div", "", "builder-item");
        const head = node(
          "div",
          "",
          "d-flex justify-content-between align-items-center mb-2",
        );
        head.append(node("strong", `${tab} item ${i + 1}`));
        const remove = node(
          "button",
          "Remove",
          "btn btn-sm btn-outline-danger",
        );
        remove.type = "button";
        remove.disabled = !can;
        remove.onclick = () => {
          l[key].splice(i, 1);
          changed();
          render();
        };
        head.append(remove);
        card.append(head);
        const row = node("div", "", "row g-3");
        keys.forEach((k, j) =>
          field(
            row,
            k[0].toUpperCase() + k.slice(1),
            item[k],
            (v) => (item[k] = v),
            key === "features" ? (j ? 400 : 100) : j ? 600 : 200,
          ),
        );
        card.append(row);
        collections.append(card);
      });
      const add = node("button", "+ Add item", "btn btn-outline-primary");
      add.type = "button";
      add.disabled = !can || l[key].length >= max;
      add.onclick = () => {
        l[key].push(Object.fromEntries(keys.map((k) => [k, ""])));
        changed();
        render();
      };
      collections.append(add);
    }
    preview();
    sync();
  }
  const data = await api("/landing");
  draft = data.draft;
  publishedAt = data.publishedAt;
  dirty = !data.updatedAt;
  try {
    const r = await fetch("/api/v1/platform/landing/public");
    if (r.ok) plans = (await r.json()).data.plans;
  } catch {}
  render();
  status(
    publishedAt
      ? "Last published: " + new Date(publishedAt).toLocaleString()
      : "Default public content is live.",
  );
  $("landingContent").classList.remove("d-none");
  $("editLanguage").onchange = (e) => {
    lang = e.target.value;
    if (lang === "ar" && !draft.ar && can) {
      draft.ar = JSON.parse(JSON.stringify(arDefault));
      dirty = true;
    }
    render();
  };
  $("landingForm").onsubmit = async (e) => {
    e.preventDefault();
    if (!can || busy) return;
    for (const l of [draft, draft.ar].filter(Boolean)) {
      for (const k of Object.keys(specs))
        if (!l[k]?.trim()) {
          status("Required field missing: " + k, true);
          return;
        }
      for (const item of [...l.features, ...l.faqs])
        if (Object.values(item).some((v) => !v.trim())) {
          status(
            "Complete all feature and FAQ fields in both languages.",
            true,
          );
          return;
        }
    }
    busy = true;
    sync();
    const snapshot = JSON.parse(JSON.stringify(draft));
    try {
      await api("/landing", { method: "PUT", body: snapshot });
      dirty = JSON.stringify(snapshot) !== JSON.stringify(draft);
      status("Draft saved. Publish to make it public.");
    } catch (e) {
      status(e.message, true);
    } finally {
      busy = false;
      sync();
    }
  };
  $("publishConfirm").onclick = async () => {
    if (!can || busy || dirty) return;
    busy = true;
    sync();
    try {
      const r = await api("/landing/publish", { method: "POST", body: {} });
      publishedAt = r.publishedAt;
      bootstrap.Modal.getOrCreateInstance($("publishModal")).hide();
      status("Published successfully.");
    } catch (e) {
      status(e.message, true);
    } finally {
      busy = false;
      sync();
    }
  };
};
