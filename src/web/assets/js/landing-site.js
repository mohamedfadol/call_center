(async () => {
  const $ = (id) => document.getElementById(id);
  const node = (tag, text, cls) => {
    const n = document.createElement(tag);
    n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  try {
    const response = await fetch(
      document.body.dataset.publicApi || "/api/v1/platform/landing/public",
    );
    if (!response.ok) throw Error("Site temporarily unavailable.");
    const { data } = await response.json();
    const { content: base, plans } = data;
    const ar =
      new URLSearchParams(location.search).get("lang") === "ar" && !!base.ar;
    const content = ar ? base.ar : base;
    document.documentElement.lang = ar ? "ar" : "en";
    document.documentElement.dir = ar ? "rtl" : "ltr";
    document.title =
      (ar ? base.seoTitleAr : base.seoTitle) ||
      content.brand + " | " + content.title;
    document.querySelector("meta[name=description]").content =
      (ar ? base.seoDescriptionAr : base.seoDescription) || content.description;
    if (/^#[0-9a-f]{6}$/i.test(base.accent || ""))
      document.documentElement.style.setProperty("--accent", base.accent);
    if (base.ar) {
      $("languageLink").hidden = false;
      $("languageLink").href = ar ? "?lang=en" : "?lang=ar";
      $("languageLink").textContent = ar ? "English" : "العربية";
    }
    if (ar && $("customerLoginLink")) {
      $("customerLoginLink").textContent = "تسجيل الدخول";
      $("customerLoginLink").href = "/login?lang=ar";
    }
    if (ar) {
      for (const [id, t] of Object.entries({
        navFeatures: "المميزات",
        navPricing: "الباقات",
        navFaq: "الأسئلة الشائعة",
        monthly: "شهري",
        annual: "سنوي",
      }))
        $(id).textContent = t;
      document.querySelector(".hero .eyebrow").textContent =
        "منصة التواصل مع العملاء";
      document.querySelector(".hero-panel").hidden = true;
      document.querySelector("#pricing p").textContent =
        "الأسعار لا تشمل الضريبة. التسجيل الإلكتروني غير متاح حالياً.";
    }
    for (const key of [
      "brand",
      "title",
      "description",
      "cta",
      "featuresTitle",
      "pricingTitle",
      "faqTitle",
      "footer",
    ])
      $(key).textContent = content[key];
    for (const f of content.features) {
      const col = node("div", "", "col-md-6 col-lg-4");
      const card = node("article", "", "tile");
      card.append(
        node("h3", f.title, "h5"),
        node("p", f.description, "text-secondary mb-0"),
      );
      col.append(card);
      $("featureRows").append(col);
    }
    for (const f of content.faqs) {
      const d = node("details", "");
      d.append(node("summary", f.question), node("p", f.answer, "mt-3"));
      $("faqRows").append(d);
    }
    function render(interval) {
      $("planRows").replaceChildren();
      for (const p of plans) {
        const prices = p.prices.filter((x) => x.billingInterval === interval);
        if (!prices.length) continue;
        const col = node("div", "", "col-md-6 col-lg-4");
        const card = node("article", "", "tile");
        card.append(
          node("h3", p.name, "h4"),
          node("p", p.description || "", "text-secondary"),
        );
        for (const price of prices)
          card.append(
            node(
              "p",
              new Intl.NumberFormat("en", {
                style: "currency",
                currency: price.currency,
              }).format(Number(price.amount)),
              "price mb-0",
            ),
            node(
              "p",
              interval === "MONTHLY"
                ? ar
                  ? "شهرياً"
                  : "per month"
                : ar
                  ? "سنوياً"
                  : "per year",
              "text-secondary",
            ),
          );
        const ul = node("ul", "", "list-unstyled");
        for (const f of p.features)
          if (f.enabled)
            ul.append(
              node(
                "li",
                "✓ " +
                  f.feature.name +
                  (f.feature.valueType === "LIMIT" && f.limitValue !== null
                    ? " · " + f.limitValue
                    : ""),
                "py-1",
              ),
            );
        card.append(ul);
        col.append(card);
        $("planRows").append(col);
      }
      if (!$("planRows").children.length)
        $("planRows").append(
          node(
            "p",
            ar
              ? "لا توجد باقات منشورة لهذه الفترة."
              : "No published plans for this billing interval.",
          ),
        );
      for (const [id, active] of [
        ["monthly", interval === "MONTHLY"],
        ["annual", interval === "ANNUAL"],
      ]) {
        $(id).className =
          "btn " + (active ? "btn-primary" : "btn-outline-primary");
        $(id).setAttribute("aria-pressed", String(active));
      }
    }
    $("monthly").onclick = () => render("MONTHLY");
    $("annual").onclick = () => render("ANNUAL");
    render("MONTHLY");
    $("siteError").hidden = true;
    $("siteContent").hidden = false;
  } catch (e) {
    $("siteError").textContent =
      "Unable to load the site. Please try again later.";
  }
})();
