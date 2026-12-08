(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const ar = document.documentElement.lang === "ar";
  const form = $("customerLogin");
  const button = $("signIn");
  const error = $("loginError");
  const password = $("password");
  const toggle = $("togglePassword");
  if (!form || !button || !error || !password || !toggle || !$("email")) return;

  toggle.addEventListener("click", () => {
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    toggle.setAttribute("aria-pressed", String(show));
    toggle.textContent = show ? (ar ? "إخفاء" : "Hide") : ar ? "إظهار" : "Show";
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = ar ? "جارٍ تسجيل الدخول..." : "Signing in...";
    error.classList.add("d-none");
    const email = $("email").value.trim();
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ email, password: password.value }),
      });
      const result = await response.json().catch(() => null);
      const token = result?.data?.accessToken;
      if (
        !response.ok ||
        result?.success === false ||
        typeof token !== "string" ||
        !token
      ) {
        throw new Error(
          result?.message || (ar ? "تعذر تسجيل الدخول" : "Unable to sign in"),
        );
      }
      const user = result.data.user;
      for (const key of [
        "bevatel_token",
        "bevatel_email",
        "bevatel_user",
        "bevatel_user_id",
        "user",
        "auth_user",
      ]) {
        localStorage.removeItem(key);
      }
      localStorage.setItem("bevatel_email", user?.email || email);
      if (user?.id) localStorage.setItem("bevatel_user_id", String(user.id));
      if (user && typeof user === "object") {
        localStorage.setItem(
          "bevatel_user",
          JSON.stringify({
            id: user.id,
            name: user.name || user.fullName,
            email: user.email || email,
            role: user.role,
            organizationId: user.organizationId,
          }),
        );
      }
      localStorage.setItem("bevatel_token", token);
      window.location.replace("/admin/");
    } catch (err) {
      error.textContent =
        err.message || (ar ? "تعذر تسجيل الدخول" : "Unable to sign in");
      error.classList.remove("d-none");
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });
})();
