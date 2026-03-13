const navLinks = document.getElementById("homeNavLinks");
const authActions = document.getElementById("homeAuthActions");

function clearAuth() {
  localStorage.removeItem("campus_auth_token");
  localStorage.removeItem("campus_auth_user");
}

async function apiMe(token) {
  const response = await fetch("/api/auth/me", {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    }
  });
  if (!response.ok) {
    throw new Error("not-authenticated");
  }
  return response.json();
}

function renderLoggedOut() {
  navLinks.innerHTML = "";
  authActions.innerHTML = `
    <a class="text-link" href="/signin.html">Sign In</a>
    <a class="dark-btn" href="/signup.html">Sign Up</a>
  `;
}

function renderLoggedIn(user) {
  navLinks.innerHTML = `
    <a href="/access.html">Browse</a>
    <a href="/uploader.html">Upload</a>
    <a href="/access.html#contributors-section">Leaderboard</a>
  `;
  authActions.innerHTML = `
    <span class="text-link">${user.name}</span>
    <button id="homeLogoutBtn" class="secondary" type="button">Logout</button>
  `;
  const logoutBtn = document.getElementById("homeLogoutBtn");
  logoutBtn.addEventListener("click", () => {
    clearAuth();
    renderLoggedOut();
  });
}

async function boot() {
  const token = localStorage.getItem("campus_auth_token");
  if (!token) {
    renderLoggedOut();
    return;
  }
  try {
    const result = await apiMe(token);
    renderLoggedIn(result.user);
  } catch {
    clearAuth();
    renderLoggedOut();
  }
}

boot();
