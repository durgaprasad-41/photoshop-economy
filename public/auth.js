const signinForm = document.getElementById("signinForm");
const signupForm = document.getElementById("signupForm");
const authMsg = document.getElementById("authMsg");

function saveAuth(token, user) {
  localStorage.setItem("campus_auth_token", token);
  localStorage.setItem("campus_auth_user", JSON.stringify(user));
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

if (signinForm) {
  signinForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    authMsg.textContent = "Signing in...";
    try {
      const form = new FormData(signinForm);
      const payload = {
        email: form.get("email"),
        password: form.get("password")
      };
      const result = await api("/api/auth/signin", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      saveAuth(result.token, result.user);
      authMsg.textContent = "Sign in successful. Redirecting...";
      window.location.href = "/access.html";
    } catch (error) {
      authMsg.textContent = `Error: ${error.message}`;
    }
  });
}

if (signupForm) {
  signupForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    authMsg.textContent = "Creating account...";
    try {
      const form = new FormData(signupForm);
      const payload = {
        name: form.get("name"),
        email: form.get("email"),
        password: form.get("password")
      };
      const result = await api("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      saveAuth(result.token, result.user);
      authMsg.textContent = "Sign up successful. Redirecting...";
      window.location.href = "/access.html";
    } catch (error) {
      authMsg.textContent = `Error: ${error.message}`;
    }
  });
}
