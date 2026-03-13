const resourceList = document.getElementById("resourceList");
const contributorsBox = document.getElementById("contributors");
const previewDialog = document.getElementById("previewDialog");
const previewTitle = document.getElementById("previewTitle");
const previewBody = document.getElementById("previewBody");
const closePreview = document.getElementById("closePreview");
const authState = document.getElementById("authState");
const contributorsTitle = document.getElementById("contributorsTitle");

const filterIds = ["q", "college", "branch", "semester", "subject", "resourceType", "yearUploaded", "sortBy"];
const userId = getOrCreateUserId();
let authUser = null;
let authToken = localStorage.getItem("campus_auth_token") || "";

function getOrCreateUserId() {
  const key = "photocopy_user_id";
  let id = localStorage.getItem(key);
  if (!id) {
    id = `u-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

async function api(url, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {})
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const response = await fetch(url, {
    headers,
    ...options
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }
  return data;
}

function clearAuth() {
  localStorage.removeItem("campus_auth_token");
  localStorage.removeItem("campus_auth_user");
  authToken = "";
  authUser = null;
}

function renderAuthState() {
  if (!authState) return;
  if (authUser) {
    const role = authUser.isAdmin ? "Admin" : "User";
    authState.innerHTML = `
      <span class="text-link">${authUser.name} (${role})</span>
      <a class="text-link" href="/">Home</a>
      <a class="dark-btn" href="/uploader.html">Share Resource</a>
      <button id="logoutBtn" class="secondary" type="button">Logout</button>
    `;
    const logoutBtn = document.getElementById("logoutBtn");
    logoutBtn.addEventListener("click", () => {
      clearAuth();
      renderAuthState();
    });
  } else {
    authState.innerHTML = `
      <a class="text-link" href="/signin.html">Sign In</a>
      <a class="dark-btn" href="/signup.html">Sign Up</a>
    `;
  }
}

async function loadCurrentUser() {
  if (!authToken) {
    window.location.href = "/signin.html";
    return false;
  }
  try {
    const data = await api("/api/auth/me");
    authUser = data.user;
  } catch {
    clearAuth();
    window.location.href = "/signin.html";
    return false;
  }
  renderAuthState();
  return true;
}

function buildQuery() {
  const qs = new URLSearchParams();
  for (const id of filterIds) {
    const value = document.getElementById(id).value.trim();
    if (value) qs.append(id, value);
  }
  return qs.toString();
}

function createActionButton(label, onClick, className = "") {
  const btn = document.createElement("button");
  btn.textContent = label;
  if (className) btn.classList.add(className);
  btn.addEventListener("click", onClick);
  return btn;
}

function openPreview(item) {
  previewTitle.textContent = `Preview: ${item.title}`;
  if (item.filePath) {
    if ((item.mimeType || "").startsWith("image/")) {
      previewBody.innerHTML = `<img src="${item.filePath}" alt="${item.title}" />`;
    } else {
      previewBody.innerHTML = `<iframe src="${item.filePath}#page=1"></iframe>`;
    }
  } else {
    previewBody.innerHTML = "<p>No file attached. Metadata only resource.</p>";
  }
  previewDialog.showModal();
}

async function vote(id, value) {
  await api(`/api/resources/${id}/vote`, {
    method: "POST",
    body: JSON.stringify({ userId, value })
  });
  await loadResources();
  await loadContributors();
}

async function rate(id, rating) {
  const result = await api(`/api/resources/${id}/rate`, {
    method: "POST",
    body: JSON.stringify({ userId, rating })
  });
  if (result.deleted) {
    alert(result.reason);
  }
  await loadResources();
  await loadContributors();
}

async function flagResource(id) {
  const reason = prompt("Reason for flagging this resource?", "inaccurate content");
  if (!reason) return;
  const result = await api(`/api/resources/${id}/flag`, {
    method: "POST",
    body: JSON.stringify({ userId, reason })
  });
  if (result.deleted) {
    alert(result.reason);
  }
  await loadResources();
  await loadContributors();
}

async function deleteResource(id, title, rating) {
  if (!authUser || !authUser.isAdmin) return;
  const ok = confirm(`Delete "${title}"?\nCurrent rating: ${rating}\nThis action cannot be undone.`);
  if (!ok) return;
  await api(`/api/resources/${id}`, { method: "DELETE" });
  await loadResources();
  await loadContributors();
}

function renderResources(items) {
  resourceList.innerHTML = "";
  if (!items.length) {
    resourceList.innerHTML = '<p class="empty">No resources found for these filters.</p>';
    return;
  }

  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "card";
    const verifiedBadge = item.verified ? '<span class="badge">Verified</span>' : "";
    card.innerHTML = `
      <h3>${item.title} ${verifiedBadge}</h3>
      <p>${item.description || "No description"}</p>
      <div class="meta">
        <span>${item.college}</span>
        <span>${item.branch} - Sem ${item.semester}</span>
        <span>${item.subject}</span>
        <span>${item.resourceType}</span>
        <span>Uploaded by ${item.uploaderName}</span>
      </div>
      <div class="meta">
        <span>Downloads: ${item.downloads}</span>
        <span>Helpfulness: ${item.helpfulness}</span>
        <span>Rating: ${item.rating} (${item.ratingCount})</span>
        <span>Flags: ${(item.flags || []).length}</span>
      </div>
    `;

    const actions = document.createElement("div");
    actions.className = "row";
    actions.appendChild(createActionButton("Preview", () => openPreview(item), "secondary"));
    actions.appendChild(
      createActionButton("Download", () => {
        window.open(`/api/resources/${item.id}/download`, "_blank");
        setTimeout(loadResources, 400);
      })
    );
    actions.appendChild(createActionButton("Upvote", () => vote(item.id, 1)));
    actions.appendChild(createActionButton("Downvote", () => vote(item.id, -1), "secondary"));
    actions.appendChild(
      createActionButton("Rate /5", async () => {
        const input = prompt("Rate this resource from 1 to 5", "5");
        if (!input) return;
        const rating = Number(input);
        if (!(rating >= 1 && rating <= 5)) {
          alert("Please enter a valid rating between 1 and 5.");
          return;
        }
        await rate(item.id, rating);
      })
    );
    actions.appendChild(createActionButton("Report Illegal", () => flagResource(item.id), "warn"));
    if (authUser && authUser.isAdmin) {
      actions.appendChild(
        createActionButton("Delete (Admin)", () => deleteResource(item.id, item.title, item.rating), "warn")
      );
    }
    card.appendChild(actions);

    resourceList.appendChild(card);
  });
}

async function loadFilters() {
  const data = await api("/api/meta");
  const collegeSelect = document.getElementById("college");
  const currentCollege = collegeSelect.value;
  const existing = new Set(Array.from(collegeSelect.options).map((opt) => opt.value));
  data.college.forEach((value) => {
    if (!existing.has(value)) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      collegeSelect.appendChild(option);
    }
  });
  if (currentCollege) collegeSelect.value = currentCollege;

  const branchSelect = document.getElementById("branch");
  const currentBranch = branchSelect.value;
  const existingBranches = new Set(Array.from(branchSelect.options).map((opt) => opt.value));
  data.branch.forEach((value) => {
    if (!existingBranches.has(value)) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      branchSelect.appendChild(option);
    }
  });
  if (currentBranch) branchSelect.value = currentBranch;

  const semesterSelect = document.getElementById("semester");
  const currentSemester = semesterSelect.value;
  const existingSemesters = new Set(Array.from(semesterSelect.options).map((opt) => opt.value));
  data.semester.forEach((value) => {
    if (!existingSemesters.has(value)) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      semesterSelect.appendChild(option);
    }
  });
  if (currentSemester) semesterSelect.value = currentSemester;

  const typeSelect = document.getElementById("resourceType");
  const currentType = typeSelect.value;
  const existingTypes = new Set(Array.from(typeSelect.options).map((opt) => opt.value));
  data.resourceType.forEach((value) => {
    if (!existingTypes.has(value)) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      typeSelect.appendChild(option);
    }
  });
  if (currentType) typeSelect.value = currentType;
}

async function loadResources() {
  const query = buildQuery();
  const data = await api(`/api/resources?${query}`);
  renderResources(data.items);
}

async function loadContributors() {
  const selectedCollege = document.getElementById("college").value.trim();
  const query = selectedCollege ? `?college=${encodeURIComponent(selectedCollege)}` : "";
  const data = await api(`/api/contributors${query}`);
  if (contributorsTitle) {
    contributorsTitle.textContent = selectedCollege
      ? `Top 3 Contributors - ${selectedCollege}`
      : "Top 3 Contributors (Overall)";
  }
  contributorsBox.innerHTML = "";
  data.items.slice(0, 3).forEach((c, index) => {
    const div = document.createElement("div");
    div.className = "contributor";
    div.innerHTML = `
      <strong>#${index + 1} ${c.uploaderName}</strong>
      <div class="meta">
        <span>Score: ${c.score}</span>
        <span>Uploads: ${c.uploads}</span>
        <span>Upvotes: ${c.upvotes}</span>
        <span>Avg Rating: ${c.avgRating}</span>
      </div>
    `;
    contributorsBox.appendChild(div);
  });
}

filterIds.forEach((id) => {
  document.getElementById(id).addEventListener("input", async () => {
    await loadResources();
    if (id === "college") {
      await loadContributors();
    }
  });
  document.getElementById(id).addEventListener("change", async () => {
    await loadResources();
    if (id === "college") {
      await loadContributors();
    }
  });
});

closePreview.addEventListener("click", () => previewDialog.close());

async function boot() {
  const ok = await loadCurrentUser();
  if (!ok) return;
  await loadFilters();
  await loadResources();
  await loadContributors();
}

boot().catch((error) => {
  resourceList.innerHTML = `<p class="empty">Failed to load: ${error.message}</p>`;
});
