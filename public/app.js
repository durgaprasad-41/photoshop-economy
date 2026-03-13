const uploadForm = document.getElementById("uploadForm");
const uploadMsg = document.getElementById("uploadMsg");
const resourceList = document.getElementById("resourceList");
const contributorsBox = document.getElementById("contributors");
const previewDialog = document.getElementById("previewDialog");
const previewTitle = document.getElementById("previewTitle");
const previewBody = document.getElementById("previewBody");
const closePreview = document.getElementById("closePreview");

const filterIds = ["q", "college", "branch", "semester", "subject", "resourceType", "yearUploaded", "sortBy"];

const userId = getOrCreateUserId();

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
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }
  return data;
}

function toDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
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

function renderResources(items) {
  resourceList.innerHTML = "";
  if (!items.length) {
    resourceList.innerHTML = `<p class="empty">No resources found for these filters.</p>`;
    return;
  }

  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "card";

    const verifiedBadge = item.verified ? `<span class="badge">Verified</span>` : "";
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
    actions.appendChild(
      createActionButton("Preview", () => openPreview(item), "secondary")
    );
    actions.appendChild(
      createActionButton("Download", () => {
        window.open(`/api/resources/${item.id}/download`, "_blank");
        setTimeout(loadResources, 500);
      })
    );
    actions.appendChild(
      createActionButton("Upvote", () => vote(item.id, 1))
    );
    actions.appendChild(
      createActionButton("Downvote", () => vote(item.id, -1), "secondary")
    );
    actions.appendChild(
      createActionButton("Rate 5", () => rate(item.id, 5))
    );
    actions.appendChild(
      createActionButton("Flag", () => flagResource(item.id), "warn")
    );
    card.appendChild(actions);

    resourceList.appendChild(card);
  });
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
    previewBody.innerHTML = `<p>No file attached. Metadata only resource.</p>`;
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
  await api(`/api/resources/${id}/rate`, {
    method: "POST",
    body: JSON.stringify({ userId, rating })
  });
  await loadResources();
  await loadContributors();
}

async function flagResource(id) {
  const reason = prompt("Reason for flagging this resource?", "inaccurate content");
  if (!reason) return;
  await api(`/api/resources/${id}/flag`, {
    method: "POST",
    body: JSON.stringify({ userId, reason })
  });
  await loadResources();
}

async function loadFilters() {
  const data = await api("/api/meta");
  ["college", "branch", "semester", "subject", "resourceType", "yearUploaded"].forEach((field) => {
    const select = document.getElementById(field);
    const current = select.value;
    select.innerHTML = '<option value="">All</option>';
    data[field].forEach((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      select.appendChild(option);
    });
    if (current) select.value = current;
  });
}

async function loadResources() {
  const query = buildQuery();
  const data = await api(`/api/resources?${query}`);
  renderResources(data.items);
}

async function loadContributors() {
  const data = await api("/api/contributors");
  contributorsBox.innerHTML = "";
  data.items.slice(0, 10).forEach((c, index) => {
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

uploadForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  uploadMsg.textContent = "Uploading...";
  try {
    const form = new FormData(uploadForm);
    const payload = {
      title: form.get("title"),
      college: form.get("college"),
      branch: form.get("branch"),
      semester: form.get("semester"),
      subject: form.get("subject"),
      resourceType: form.get("resourceType"),
      examYear: form.get("examYear"),
      description: form.get("description"),
      uploaderName: form.get("uploaderName") || "Anonymous",
      uploaderId: userId
    };

    const file = form.get("file");
    if (file && file.size > 0) {
      payload.fileName = file.name;
      payload.fileData = await toDataUrl(file);
    }

    await api("/api/resources", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    uploadForm.reset();
    uploadMsg.textContent = "Upload successful.";
    await loadFilters();
    await loadResources();
    await loadContributors();
  } catch (error) {
    uploadMsg.textContent = `Error: ${error.message}`;
  }
});

filterIds.forEach((id) => {
  document.getElementById(id).addEventListener("input", loadResources);
  document.getElementById(id).addEventListener("change", loadResources);
});

closePreview.addEventListener("click", () => previewDialog.close());

async function boot() {
  await loadFilters();
  await loadResources();
  await loadContributors();
}

boot().catch((error) => {
  resourceList.innerHTML = `<p class="empty">Failed to load: ${error.message}</p>`;
});
